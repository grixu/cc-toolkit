// Says which layer of a stack of branches a review covers, and what the layers above it change.
import { join } from 'node:path'
import { git } from './change_diffs.mjs'
import { commandArgument, contextArgument, fail, optionalArgument, readJson, writeJson } from './review_context.mjs'
import { commitOf, findChain, isAncestor, trunkRef, tryGit } from './stack_sources.mjs'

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
  const isThisLayer = scope.base === stack.current.base && stack.below.length > 0
  writeJson(join(context, 'scope.json'), {
    ...scope,
    // The review history tells one base from another by name, and a layer's base is passed as a commit.
    base_ref: isThisLayer ? stack.below.at(-1).branch : scope.base_ref,
    stack: recorded,
  })
  return { stack: recorded }
}

// Null for a branch that stands alone on its trunk.
function readStack(checkout, pullRequest) {
  const chain = findChain(checkout, { pullRequest })
  if (!chain || chain.below.length + chain.above.length === 0) return null

  const trunk = trunkRef(checkout, chain.trunk)
  const trunkBase = trunk && tryGit(checkout, ['merge-base', 'HEAD', trunk])
  if (!trunkBase) return null

  const notes = [...chain.notes]
  const current = { ...chain.current, head: git(checkout, ['rev-parse', 'HEAD']).trim() }
  const [below, above] = [chain.below, chain.above].map((layers) => layers.map((layer) => withHead(layer, checkout, notes)))

  const placed = []
  let parent = { branch: chain.trunk, head: commitOf(checkout, trunk), isTrunk: true }
  for (const layer of [...below, current, ...above]) {
    placed.push(layer.head && parent.head ? placeOn(parent, layer, checkout, notes) : { ...layer, base: null, behind_parent: null })
    parent = layer
  }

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
  if (!pushed && !local) notes.push(`${layer.branch} is not in this clone and could not be fetched, so it was not read`)
  if (pushed && local && pushed !== local) notes.push(`${layer.branch} was read as pushed, and the local branch differs`)
  return { ...layer, head: pushed ?? local }
}

function pushedHead({ branch, head }, checkout) {
  if (!head) return commitOf(checkout, `refs/remotes/origin/${branch}`)
  if (commitOf(checkout, head)) return head

  tryGit(checkout, ['fetch', '--quiet', '--no-tags', 'origin', head], { timeout: FETCH_TIMEOUT_MS })
  return commitOf(checkout, head)
}

function placeOn(parent, layer, checkout, notes) {
  const isBehind = !isAncestor(checkout, parent.head, layer.head)
  const { base, isCertain } = layerBase(parent, layer, checkout, isBehind)

  // Every branch falls behind the trunk, so only a parent inside the stack is worth a note.
  if (isBehind && !parent.isTrunk) {
    const range = isCertain ? '' : `; if ${parent.branch} was rewritten, its old commits count as part of this layer`
    notes.push(`${layer.branch ?? 'HEAD'} is behind ${parent.branch} and needs a merge or a rebase${range}`)
  }
  return { branch: layer.branch, pr: layer.pr, base, head: layer.head, behind_parent: isBehind }
}

function layerBase(parent, layer, checkout, isBehind) {
  if (layer.base && isAncestor(checkout, layer.base, layer.head)) return { base: commitOf(checkout, layer.base), isCertain: true }

  const refs = [`refs/heads/${parent.branch}`, `refs/remotes/origin/${parent.branch}`].filter((ref) => commitOf(checkout, ref))
  const mergeBases = [parent.head, ...refs].map((ref) => tryGit(checkout, ['merge-base', ref, layer.head]))
  // A parent that was amended is no longer an ancestor, but its reflog still knows the commit this layer was cut from.
  const forkPoints = isBehind ? refs.map((ref) => tryGit(checkout, ['merge-base', '--fork-point', ref, layer.head])) : []

  return {
    base: closestTo(layer.head, [...mergeBases, ...forkPoints].filter(Boolean), checkout),
    isCertain: !isBehind || forkPoints.some(Boolean),
  }
}

function closestTo(head, commits, checkout) {
  const distance = (commit) => Number(git(checkout, ['rev-list', '--count', `${commit}..${head}`]))
  const [closest] = [...new Set(commits)].map((commit) => ({ commit, away: distance(commit) })).sort((a, b) => a.away - b.away)
  return closest?.commit ?? null
}

// Each reviewed file a layer above changes too, with the last layer that does.
function laterChanges(checkout, above, reviewed) {
  const later = new Map()
  for (const { branch, base, head } of above) {
    if (!base) continue
    const changed = git(checkout, ['diff', '--no-relative', '--no-renames', '--name-only', '-z', base, head]).split('\0')
    for (const path of changed.filter((path) => reviewed.has(path))) {
      later.set(path, { path, branches: [...(later.get(path)?.branches ?? []), branch], head })
    }
  }
  return [...later.values()]
}
