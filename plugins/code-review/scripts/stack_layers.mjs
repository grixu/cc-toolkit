// Says which layer of a stack of branches a review covers, and what the layers above it change.
import { join } from 'node:path'
import { git } from './change_diffs.mjs'
import { commandArgument, contextArgument, fail, optionalArgument, readJson, writeJson } from './review_context.mjs'
import { commitOf, countCommits, findChain, isAncestor, trunkRef, tryGit } from './stack_sources.mjs'

const FETCH_TIMEOUT_MS = 60_000

const commands = { show, record }
const run = commands[commandArgument()] ?? fail('usage: stack_layers.mjs show [--checkout <path>], or record --context <dir> [--pr <number>]')
console.log(JSON.stringify(run(), null, 1))

function show() {
  return { stack: readStack(git(optionalArgument('checkout') ?? '.', ['rev-parse', '--show-toplevel']).trim()) }
}

function record() {
  const context = contextArgument()
  const scope = readJson(join(context, 'scope.json'))
  if (!scope.diff_args) return { stack: null }

  const stack = readStack(scope.checkout, optionalArgument('pr'))
  if (!stack) return { stack }

  const paths = [...scope.files, ...(scope.skipped ?? [])].map(({ path }) => path)
  const recorded = { ...stack, later: laterChanges(scope.checkout, stack.above, new Set(paths)) }
  writeJson(join(context, 'scope.json'), {
    ...scope,
    // The review history tells one base from another by name, and a layer's base is passed as a commit.
    base_ref: baseName(scope, stack),
    stack: recorded,
  })
  return { stack: recorded }
}

function baseName({ base, base_ref: given }, { below, current, trunk, trunk_base: trunkBase }) {
  if (base === trunkBase) return trunk
  return base === current.base && below.length > 0 ? below.at(-1).branch : given
}

// Null for a branch that stands alone on its trunk.
function readStack(checkout, pullRequest) {
  const chain = findChain(checkout, { pullRequest })
  if (!chain || chain.below.length + chain.above.length + chain.notes.length === 0) return null

  const trunk = trunkRef(checkout, chain.trunk)
  const trunkBase = trunk && tryGit(checkout, ['merge-base', 'HEAD', trunk])
  if (!trunkBase) return null

  const notes = [...chain.notes]
  const current = { ...chain.current, head: git(checkout, ['rev-parse', 'HEAD']).trim() }
  const [below, above] = [chain.below, chain.above].map((layers) => layers.map((layer) => withHead(layer, checkout, notes)))
  const placed = placeLayers([...below, current, ...above], { branch: chain.trunk, head: commitOf(checkout, trunk), isTrunk: true }, checkout, notes)

  return {
    source: chain.source,
    trunk: trunk.replace(/^refs\/(remotes|heads)\//, ''),
    trunk_base: trunkBase,
    below: placed.slice(0, below.length),
    current: placed[below.length],
    above: placed.slice(below.length + 1),
    notes,
  }
}

// The pushed head wins over a local branch, since that is what its pull request will merge.
function withHead(layer, checkout, notes) {
  const local = commitOf(checkout, `refs/heads/${layer.branch}`)
  const pushed = pushedHead(layer, checkout)
  // A local branch cannot stand in for a head GitHub named, because it may hold a fix nobody pushed.
  const head = pushed ?? (layer.head ? null : local)

  if (!head) notes.push(`the pushed head of ${layer.branch} could not be fetched, so the layer was not read`)
  if (pushed && local && pushed !== local) notes.push(`${layer.branch} was read as pushed, and the local branch differs`)
  return { ...layer, head }
}

function pushedHead({ branch, head }, checkout) {
  if (!head) return commitOf(checkout, `refs/remotes/origin/${branch}`)
  if (commitOf(checkout, head)) return head

  tryGit(checkout, ['fetch', '--quiet', '--no-tags', 'origin', head], { timeout: FETCH_TIMEOUT_MS })
  return commitOf(checkout, head)
}

function placeLayers(layers, trunk, checkout, notes) {
  const placed = []
  let parent = trunk
  for (const layer of layers) {
    placed.push(layer.head && parent.head ? placeOn(parent, layer, checkout, notes) : { ...layer, base: null })
    parent = placed.at(-1)
  }

  return placed
}

function placeOn(parent, layer, checkout, notes) {
  const isBehind = !isAncestor(checkout, parent.head, layer.head) && !hasNewerLocal(parent, layer, checkout)
  const { base, isCertain } = layerBase(parent, layer, checkout, isBehind)

  // Every branch falls behind the trunk, so only a parent inside the stack is worth a note.
  if (isBehind && !parent.isTrunk) {
    const range = isCertain ? '' : `; if ${parent.branch} was rewritten, its old commits count as part of this layer`
    notes.push(`${layer.branch ?? 'HEAD'} is behind ${parent.branch} and needs a merge or a rebase${range}`)
  }

  return { branch: layer.branch, pr: layer.pr, base, head: layer.head }
}

// The user may have changed the branch below and moved this one onto it before pushing either.
function hasNewerLocal(parent, layer, checkout) {
  const local = commitOf(checkout, `refs/heads/${parent.branch}`)
  return Boolean(local) && !isAncestor(checkout, local, parent.head) && isAncestor(checkout, local, layer.head)
}

function layerBase(parent, layer, checkout, isBehind) {
  const recorded = layer.base && isAncestor(checkout, layer.base, layer.head) ? commitOf(checkout, layer.base) : null
  const refs = [`refs/heads/${parent.branch}`, `refs/remotes/origin/${parent.branch}`].filter((ref) => commitOf(checkout, ref))
  const mergeBases = [parent.head, ...refs].map((ref) => tryGit(checkout, ['merge-base', ref, layer.head]))
  if (!isBehind) return { base: closestTo(layer.head, [recorded, ...mergeBases], checkout), isCertain: true }

  // A parent that was amended is no longer an ancestor, but its reflog still knows the commit this layer was cut from.
  const forkPoints = refs.map((ref) => tryGit(checkout, ['merge-base', '--fork-point', ref, layer.head]))
  // Once the reflog forgets that commit, the fork point is where the parent itself began.
  const isInsideParent = (commit) => commit && !(parent.base && isAncestor(checkout, commit, parent.base))

  return {
    base: closestTo(layer.head, [recorded, ...mergeBases, ...forkPoints], checkout),
    isCertain: Boolean(recorded) || forkPoints.some(isInsideParent),
  }
}

function closestTo(head, commits, checkout) {
  const candidates = [...new Set(commits.filter(Boolean))]
  const [closest] = candidates.map((commit) => ({ commit, away: countCommits(checkout, `${commit}..${head}`) })).sort((a, b) => a.away - b.away)
  return closest?.commit ?? null
}

// Each reviewed file the layers above change too, with every such branch and the head of the last one.
function laterChanges(checkout, above, reviewed) {
  const later = new Map()
  for (const { branch, base, head } of above) {
    const start = base && tryGit(checkout, ['merge-base', 'HEAD', head])
    if (!start) continue

    // A layer that never saw the reviewed version of a file cannot show that a defect in it was fixed.
    const unseen = new Set(changedPaths(checkout, start))
    for (const path of changedPaths(checkout, base, head).filter((path) => reviewed.has(path) && !unseen.has(path))) {
      later.set(path, { path, branches: [...(later.get(path)?.branches ?? []), branch], head })
    }
  }

  return [...later.values()]
}

// With one commit, up to the working tree.
function changedPaths(checkout, ...commits) {
  return git(checkout, ['diff', '--no-relative', '--no-renames', '--name-only', '-z', ...commits]).split('\0').filter(Boolean)
}
