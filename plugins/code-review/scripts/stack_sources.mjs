// Finds the chain of branches the reviewed one belongs to, from the best source that can tell.
import { execFileSync } from 'node:child_process'
import { checkedOutBranch, git } from './change_diffs.mjs'

const GH_TIMEOUT_MS = 20_000
const PULL_REQUEST_LIMIT = 1_000
const PULL_REQUEST_FIELDS = 'number,headRefName,baseRefName,headRefOid,headRepositoryOwner,isCrossRepository'
const TRUNK_NAMES = ['main', 'master']

// Every answer lists its layers from the bottom of the stack up, trunk and current branch left out.
export function findChain(checkout, { pullRequest }) {
  const trunk = trunkName(checkout)
  const head = git(checkout, ['rev-parse', 'HEAD']).trim()
  const branch = checkedOutBranch(checkout)

  // `gh stack` answers for the branch checked out, which a review of a pull request may not be.
  const fromExtension = branch && !pullRequest && chainFromExtension(checkout, branch)
  if (fromExtension) return fromExtension

  const open = openPullRequests(checkout)
  // A fork may name its branch after one of ours.
  const pullRequests = open.filter((pullRequest) => !pullRequest.isCrossRepository && !isRelease(pullRequest, trunk))
  const current = open.find(({ number }) => String(number) === pullRequest)
    ?? pullRequests.find(({ headRefName }) => headRefName === branch)
    ?? (branch ? undefined : pullRequests.find(({ headRefOid }) => headRefOid === head))
  if (current) return isRelease(current, trunk) ? null : chainFromPullRequests(pullRequests, current)

  return trunk && chainFromAncestry(checkout, { trunk, branch, head, pullRequests })
}

function chainFromExtension(checkout, branch) {
  const stack = ghJson(checkout, ['stack', 'view', '--json'])
  if (stack?.currentBranch !== branch || !Array.isArray(stack.branches)) return null

  const position = stack.branches.findIndex(({ name }) => name === branch)
  if (position < 0) return null

  // The extension's own record of a head is as old as its last command.
  const layerOf = ({ name, base, pr }) => ({ branch: name, pr: pr?.number ?? null, head: null, base: base ?? null })
  const openLayers = (branches) => branches.filter(({ isMerged }) => !isMerged).map(layerOf)
  return {
    source: 'gh-stack',
    trunk: stack.trunk,
    below: openLayers(stack.branches.slice(0, position)),
    current: layerOf(stack.branches[position]),
    above: openLayers(stack.branches.slice(position + 1)),
    notes: [],
  }
}

function openPullRequests(checkout) {
  const list = ghJson(checkout, ['pr', 'list', '--state', 'open', '--limit', String(PULL_REQUEST_LIMIT), '--json', PULL_REQUEST_FIELDS])
  // A list that reached the limit may lack a layer, which would go unnoticed.
  return Array.isArray(list) && list.length < PULL_REQUEST_LIMIT ? list : []
}

// The trunk going into another branch: every pull request on the trunk would count as a layer above it.
function isRelease({ headRefName, isCrossRepository }, trunk) {
  return headRefName === trunk && !isCrossRepository
}

function chainFromPullRequests(pullRequests, current) {
  const seen = new Set([current])
  const below = []
  const above = []
  const notes = []

  for (let layer = current; ; layer = below[0]) {
    const parent = pullRequests.find(({ headRefName }) => headRefName === layer.baseRefName)
    if (!parent || seen.has(parent)) break
    seen.add(parent)
    below.unshift(parent)
  }

  for (let layer = current; ; layer = above.at(-1)) {
    const children = layer.isCrossRepository ? [] : pullRequests.filter(({ baseRefName }) => baseRefName === layer.headRefName)
    if (children.length > 1) notes.push(`${children.length} pull requests build on ${layer.headRefName}, so none of them was read`)
    if (children.length !== 1 || seen.has(children[0])) break
    seen.add(children[0])
    above.push(children[0])
  }

  return {
    source: 'pull-requests',
    trunk: (below[0] ?? current).baseRefName,
    below: below.map(pullRequestLayer),
    current: pullRequestLayer(current),
    above: above.map(pullRequestLayer),
    notes,
  }
}

function pullRequestLayer({ headRefName, number, headRefOid, headRepositoryOwner, isCrossRepository }) {
  // Written the way GitHub shows it, which no local branch can be named: a fork's `main` is not ours.
  const branch = isCrossRepository ? `${headRepositoryOwner?.login ?? 'fork'}:${headRefName}` : headRefName
  return { branch, pr: number, head: headRefOid, base: null }
}

// Git keeps no record of what a branch was cut from: a branch merged into this one looks like a layer too.
function chainFromAncestry(checkout, { trunk, branch, head, pullRequests }) {
  const trunkHead = trunkRef(checkout, trunk)
  // Every branch cut from the trunk builds on a commit the trunk already has.
  if (branch === trunk || isAncestor(checkout, head, trunkHead)) return null

  const layerOf = ({ name, tip }) => ({ branch: name, pr: numberOf(name), head: tip, base: null })
  const numberOf = (name) => pullRequests.find(({ headRefName }) => headRefName === name)?.number ?? null
  const branches = (...filters) => localBranches(checkout, filters).filter(({ name, tip }) => name !== trunk && name !== branch && tip !== head)

  const below = lineage(checkout, branches('--merged', head, '--no-merged', trunkHead)).map(layerOf)
  const above = lineage(checkout, branches('--contains', head)).map(layerOf)
  if (below.length + above.length === 0) return null

  return {
    source: 'ancestry',
    trunk,
    below,
    current: { branch, pr: numberOf(branch), head, base: null },
    above,
    notes: ['guessed from local branches, where a merged branch looks like a layer'],
  }
}

function localBranches(checkout, filters) {
  const listing = git(checkout, ['for-each-ref', '--format=%(objectname) %(refname:lstrip=2)', ...filters, 'refs/heads'])
  return listing.split('\n').filter(Boolean).map((line) => {
    const [tip, name] = line.split(' ')
    return { tip, name }
  })
}

// Bottom to top. Of branches that do not build on each other, the one closer to the top is kept.
function lineage(checkout, branches) {
  const depth = new Map(branches.map(({ tip }) => [tip, countCommits(checkout, tip)]))
  const chain = []
  for (const candidate of [...branches].sort((a, b) => depth.get(b.tip) - depth.get(a.tip))) {
    const isBelowChain = chain.length === 0 || (candidate.tip !== chain[0].tip && isAncestor(checkout, candidate.tip, chain[0].tip))
    if (isBelowChain) chain.unshift(candidate)
  }

  return chain
}

// With one commit, up to the working tree.
export function changedPaths(checkout, ...commits) {
  return git(checkout, ['diff', '--no-relative', '--no-renames', '--name-only', '-z', ...commits]).split('\0').filter(Boolean)
}

export function countCommits(checkout, ...range) {
  return Number(git(checkout, ['rev-list', '--count', ...range]))
}

export function refsOf(branch, checkout) {
  return [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`].filter((ref) => commitOf(checkout, ref))
}

// Where a commit left a branch, known from the branch's reflog even when it was amended or rebased since.
export function forkPoints(branch, commit, checkout) {
  return refsOf(branch, checkout).map((ref) => tryGit(checkout, ['merge-base', '--fork-point', ref, commit])).filter(Boolean)
}

function trunkName(checkout) {
  const remoteHead = tryGit(checkout, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])?.replace(/^origin\//, '')
  return [remoteHead, ...TRUNK_NAMES].find((name) => name && trunkRef(checkout, name)) ?? null
}

export function trunkRef(checkout, name) {
  return [`refs/remotes/origin/${name}`, `refs/heads/${name}`].find((ref) => commitOf(checkout, ref)) ?? null
}

export function commitOf(checkout, name) {
  return tryGit(checkout, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`])
}

export function isAncestor(checkout, ancestor, commit) {
  return tryGit(checkout, ['merge-base', '--is-ancestor', ancestor, commit]) !== null
}

// Null when git exits non-zero: for a question, the answer "no".
export function tryGit(checkout, args, options = {}) {
  try {
    return git(checkout, args, { ...options, quiet: true }).trim()
  } catch {
    return null
  }
}

// No `gh`, no login, no network or no such command all mean the same here: ask the next source.
function ghJson(checkout, args) {
  try {
    const environment = { ...process.env, GH_PROMPT_DISABLED: '1' }
    const stdio = ['ignore', 'pipe', 'ignore']
    return JSON.parse(execFileSync('gh', args, { cwd: checkout, encoding: 'utf8', env: environment, maxBuffer: 1 << 28, stdio, timeout: GH_TIMEOUT_MS }))
  } catch {
    return null
  }
}
