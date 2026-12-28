// Says which layer of a stack of branches a review covers, and what the layers above it change.
import { join } from 'node:path'
import { checkedOutBranch, checkoutArgument, git } from './change_diffs.mjs'
import { assignSites } from './layer_owners.mjs'
import { commandArgument, contextArgument, fail, optionalArgument, readJson, writeJson } from './review_context.mjs'
import { changedPaths, commitOf, countCommits, findChain, forkPoints, isAncestor, refsOf, trunkRef, tryGit } from './stack_sources.mjs'

const FETCH_TIMEOUT_MS = 60_000

const USAGE = 'usage: stack_layers.mjs show [--checkout <path>] [--pr <number>], record --context <dir> [--pr <number>], '
  + 'record-whole --context <dir> --checkout <path> [--pr <number>], or assign --context <dir>'

const commands = { show, record, 'record-whole': recordWhole, assign }
const run = commands[commandArgument()] ?? fail(USAGE)
console.log(JSON.stringify(run(), null, 1))

function show() {
  const checkout = checkoutArgument()
  const stack = readStack(checkout, optionalArgument('pr'))
  const whole = stack && wholeStack(stack, checkout)
  return { stack, whole: whole && { ...whole, files: changedFiles(checkout, whole.trunk_base, whole.current.head) } }
}

// A renamed file is one file to the reader, though two paths.
function changedFiles(checkout, base, head) {
  return git(checkout, ['diff', '--name-only', '--find-renames', '-z', base, head]).split('\0').filter(Boolean).length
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

// The review reads a detached worktree of the top layer, which no longer says where in the stack the user is.
function recordWhole() {
  const context = contextArgument()
  const scope = readJson(join(context, 'scope.json'))
  const checkout = checkoutArgument()
  const stack = readStack(checkout, optionalArgument('pr'))
  const whole = (stack && wholeStack(stack, checkout)) ?? fail('no stack to review as a whole')
  if (tryGit(scope.checkout, ['rev-parse', 'HEAD']) !== whole.current.head) fail('the top of the stack moved since this review started')

  const recorded = { ...whole, later: [] }
  writeJson(join(context, 'scope.json'), { ...scope, base_ref: whole.trunk, stack: recorded })
  return { stack: recorded }
}

function assign() {
  const context = contextArgument()
  const { checkout, stack } = readJson(join(context, 'scope.json'))
  if (!stack?.whole) fail('scope.json records no whole stack')

  const sites = readJson(join(context, 'sites.json'))
  return { sites: assignSites(sites, { checkout, trunkBase: stack.trunk_base, layers: [...stack.below, stack.current] }) }
}

// The same stack as its topmost layer sees it, which is the shape every reader of `stack` knows.
function wholeStack({ source, trunk, below, current, above, notes }, checkout) {
  // The commits of a layer nobody could read would be taken for those of the layer above it.
  if (below.some(({ head }) => !head)) return null

  const firstUnread = above.findIndex(({ head }) => !head)
  const readAbove = firstUnread < 0 ? above : above.slice(0, firstUnread)
  const layers = [...below, current, ...readAbove]
  if (layers.length < 2) return null

  const top = layers.at(-1)
  const userBranch = checkedOutBranch(checkout)
  const fullTrunk = trunkRef(checkout, trunk.replace(/^origin\//, ''))
  return {
    source,
    trunk,
    trunk_base: tryGit(checkout, ['merge-base', top.head, fullTrunk]),
    whole: true,
    checked_out: layers.find(({ branch }) => branch === userBranch)?.branch ?? null,
    below: layers.slice(0, -1),
    current: top,
    above: [],
    notes: [...notes, ...missingFrom(top, layers, fullTrunk, checkout), 'a defect that one layer adds and a later one fixes does not show here'],
  }
}

// What the top never took in from a layer is not in the code under review.
function missingFrom(top, layers, trunk, checkout) {
  return layers.flatMap(({ branch, head }) => {
    const missing = countCommits(checkout, head, `^${top.head}`, `^${trunk}`)
    return missing > 0 ? [`${missing} commit${missing > 1 ? 's' : ''} of ${branch} not in ${top.branch}, so not reviewed`] : []
  })
}

function baseName({ base, base_ref: given }, { below, current, trunk, trunk_base: trunkBase }) {
  if (base === trunkBase) return trunk
  return base === current.base && below.length > 0 ? below.at(-1).branch : given
}

// Null for a branch that stands alone on its trunk, or whose start on the trunk cannot be found.
function readStack(checkout, pullRequest) {
  const chain = findChain(checkout, { pullRequest })
  if (!chain || chain.below.length + chain.above.length + chain.notes.length === 0) return null

  const notes = [...chain.notes]
  const current = isCheckedOut(chain.current, checkout)
    ? { ...chain.current, head: git(checkout, ['rev-parse', 'HEAD']).trim() }
    : withHead(chain.current, checkout, notes)
  const trunk = trunkRef(checkout, chain.trunk)
  const trunkBase = trunk && current.head && tryGit(checkout, ['merge-base', current.head, trunk])
  if (!trunkBase) return null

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

// A pull request may be asked about from any checkout, one on no branch included.
function isCheckedOut({ branch, head }, checkout) {
  const userBranch = checkedOutBranch(checkout)
  return userBranch ? userBranch === branch : commitOf(checkout, 'HEAD') === head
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
  const mergeBases = [parent.head, ...refsOf(parent.branch, checkout)].map((ref) => tryGit(checkout, ['merge-base', ref, layer.head]))
  if (!isBehind) return { base: closestTo(layer.head, [recorded, ...mergeBases], checkout), isCertain: true }

  // A parent that was amended is no longer an ancestor, but its reflog still knows the commit this layer was cut from.
  const cutFrom = forkPoints(parent.branch, layer.head, checkout)
  // Once the reflog forgets that commit, the fork point is where the parent itself began.
  const isInsideParent = (commit) => !(parent.base && isAncestor(checkout, commit, parent.base))

  return {
    base: closestTo(layer.head, [recorded, ...mergeBases, ...cutFrom], checkout),
    isCertain: Boolean(recorded) || cutFrom.some(isInsideParent),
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
