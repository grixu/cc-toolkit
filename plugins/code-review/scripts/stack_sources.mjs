// Finds the chain of branches the reviewed one belongs to, from the best source that can tell.
import { execFileSync } from 'node:child_process'
import { git } from './change_diffs.mjs'

const GH_TIMEOUT_MS = 20_000
const PULL_REQUEST_LIMIT = 1_000
const PULL_REQUEST_FIELDS = 'number,headRefName,baseRefName,headRefOid,isCrossRepository'
const TRUNK_NAMES = ['main', 'master']

// Every answer lists its layers from the bottom of the stack up, trunk and current branch left out.
export function findChain(checkout, { pullRequest } = {}) {
  const head = git(checkout, ['rev-parse', 'HEAD']).trim()
  const branch = git(checkout, ['branch', '--show-current']).trim() || null

  // `gh stack` answers for the branch checked out, which a review of a pull request may not be.
  const fromExtension = branch && !pullRequest && chainFromExtension(checkout, branch)
  if (fromExtension) return fromExtension

  const pullRequests = openPullRequests(checkout)
  const current = pullRequests.find(({ number }) => String(number) === pullRequest)
    ?? pullRequests.find(({ headRefName }) => headRefName === branch)
    ?? (branch ? undefined : pullRequests.find(({ headRefOid }) => headRefOid === head))
  if (current) return chainFromPullRequests(pullRequests, current)

  return chainFromAncestry(checkout, { branch, head, pullRequests })
}

function chainFromExtension(checkout, branch) {
  const stack = ghJson(checkout, ['stack', 'view', '--json'])
  if (stack?.currentBranch !== branch || !Array.isArray(stack.branches)) return null

  const position = stack.branches.findIndex(({ name }) => name === branch)
  const layerOf = ({ name, head, base, pr }) => ({ branch: name, pr: pr?.number ?? null, head: head ?? null, base: base ?? null })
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
  // A fork may name its branch after one of ours.
  return Array.isArray(list) ? list.filter(({ isCrossRepository }) => !isCrossRepository) : []
}

function chainFromPullRequests(pullRequests, current) {
  const seen = new Set([current])
  const unseen = (pullRequest) => pullRequest && !seen.has(pullRequest) && seen.add(pullRequest)
  const below = []
  const above = []
  const notes = []

  for (let layer = current; ; layer = below[0]) {
    const parent = pullRequests.find(({ headRefName }) => headRefName === layer.baseRefName)
    if (!unseen(parent)) break
    below.unshift(parent)
  }

  for (let layer = current; ; layer = above.at(-1)) {
    const children = pullRequests.filter(({ baseRefName }) => baseRefName === layer.headRefName)
    if (children.length > 1) notes.push(`${children.length} pull requests build on ${layer.headRefName}, so none of them was read`)
    if (children.length !== 1 || !unseen(children[0])) break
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

function pullRequestLayer({ headRefName, number, headRefOid }) {
  return { branch: headRefName, pr: number, head: headRefOid, base: null }
}

// Git keeps no record of what a branch was cut from: a branch merged into this one looks like a layer too.
function chainFromAncestry(checkout, { branch, head, pullRequests }) {
  const trunk = trunkName(checkout)
  if (!trunk || branch === trunk) return null

  const layerOf = ({ name, tip }) => ({ branch: name, pr: numberOf(name), head: tip, base: null })
  const numberOf = (name) => pullRequests.find(({ headRefName }) => headRefName === name)?.number ?? null
  const branches = (...filters) => localBranches(checkout, filters).filter(({ name, tip }) => name !== trunk && name !== branch && tip !== head)

  return {
    source: 'ancestry',
    trunk,
    below: lineage(checkout, branches('--merged', head, '--no-merged', trunkRef(checkout, trunk)), head).map(layerOf),
    current: { branch, pr: numberOf(branch), head, base: null },
    above: lineage(checkout, branches('--contains', head)).map(layerOf),
    notes: ['guessed from local branches, where a merged branch looks like a layer'],
  }
}

function localBranches(checkout, filters) {
  const listing = git(checkout, ['for-each-ref', '--format=%(objectname) %(refname:short)', ...filters, 'refs/heads'])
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
    if (chain.length === 0 || (candidate.tip !== chain[0].tip && isAncestor(checkout, candidate.tip, chain[0].tip))) chain.unshift(candidate)
  }
  return chain
}

function countCommits(checkout, commit) {
  return Number(git(checkout, ['rev-list', '--count', commit]))
}

function trunkName(checkout) {
  const remoteHead = tryGit(checkout, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
  if (remoteHead) return remoteHead.replace(/^origin\//, '')
  return TRUNK_NAMES.find((name) => trunkRef(checkout, name)) ?? null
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

// Null when git exits non-zero, which for these questions is the answer "no".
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
