// Remembers what the last review of a branch read and found, so the next one can judge only what is new.
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { digestChange, git, hash } from './change_diffs.mjs'
import { filesReadWhole } from './coverage.mjs'
import { parseReport } from './report_findings.mjs'
import { commandArgument, contextArgument, fail, isExternalReview, optionalArgument, readJson, writeJson } from './review_context.mjs'

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT_RULES = ['CODING_STANDARDS.md', 'CODING_STANDARDS.local.md', 'CONTRIBUTING.md', 'CLAUDE.md', 'AGENTS.md', '.cursor/rules', '.claude/rules']
const NESTED_RULES = ['CLAUDE.md', 'AGENTS.md', '.claude/rules/*.md'].map((name) => `:(glob)**/${name}`)
const MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000
const REPO_HASH_LENGTH = 8
// A project's own hookify rule may catch secrets under any name.
const SECRET_RULE = /secret|credential|password|token|api[-_ ]?key/i

const commands = { delta, narrow, save }
const run = commands[commandArgument()] ?? fail('usage: review_state.mjs delta|narrow|save --context <dir> [--pr <number>]')
console.log(JSON.stringify(run(contextArgument())))

function delta(context) {
  const scope = readJson(join(context, 'scope.json'))
  if (!scope.diff_args) return { history: 'none', reason: 'a review of named paths keeps no history' }

  const store = storePath(scope.checkout, optionalArgument('pr'))
  if (!store) return { history: 'none', reason: 'the checkout is on no branch' }

  const current = fingerprint(scope, store)
  writeJson(currentPath(context), current)

  const earlier = readEarlier(store)
  if (!earlier) return { history: 'first' }

  // A full review gets them too: no lens is sure to raise an open finding a second time.
  const findings = earlier.findings.map((finding) => relocate(finding, scope.checkout))
  writeJson(join(context, 'earlier.json'), { since: dateOf(earlier.at), findings })

  return {
    history: 'earlier',
    at: earlier.at,
    base_changed: baseChange(earlier.base_ref, scope.base_ref),
    rules_changed: earlier.rules !== current.rules,
    new_files: newForAnyLens(scope, current, earlier).size,
    total_files: Object.keys(current.digests).length,
    open_findings: findings.length,
  }
}

// The base commit moves with every rebase, so only the names tell one base from another.
function baseChange(from, to) {
  return from && to && from !== to ? { from, to } : null
}

function narrow(context) {
  const scope = readJson(join(context, 'scope.json'))
  if (scope.incremental) return { narrowed: false, reason: 'scope.json is already narrowed' }

  const store = readCurrent(context)?.store
  const earlier = store && readEarlier(store)
  if (!earlier) return { narrowed: false, reason: 'no earlier review' }

  // The user may have edited files while deciding what to cover.
  const current = fingerprint(scope, store)
  writeJson(currentPath(context), current)
  if (earlier.rules !== current.rules) return { narrowed: false, reason: 'the rules changed since the last review' }

  const since = dateOf(earlier.at)
  const newFiles = newForAnyLens(scope, current, earlier)
  const entries = scope.lenses.active.map((entry) => narrowEntry(entry, current, earlier, newFiles))
  const incremental = { since, new: newFiles.size, total: Object.keys(current.digests).length }

  scope.lenses.active = entries.filter(({ files }) => files.length > 0)
  scope.lenses.inactive.push(...entries.filter(isIdleLens).map(({ lens }) => ({ lens, reason: `nothing new since ${since}` })))
  writeJson(join(context, 'scope.json'), { ...scope, incremental })

  return { narrowed: true, ...incremental, active: scope.lenses.active.map(({ lens }) => lens), open_findings: earlier.findings.length }
}

function save(context) {
  const current = readCurrent(context)
  if (!current) return { saved: false, reason: 'this review keeps no history' }

  const report = join(context, 'cr-report.md')
  if (!existsSync(report)) return { saved: false, reason: 'no cr-report.md in the context directory' }

  const scope = readJson(join(context, 'scope.json'))
  const earlier = readEarlier(current.store)
  const at = new Date().toISOString()
  const { findings, unparsed } = parseReport(readFileSync(report, 'utf8'), dateOf(at))

  const state = {
    at,
    base_ref: scope.base_ref ?? null,
    rules: current.rules,
    reads: { ...readsStillValid(earlier, current), ...readsOf(context, current, earlier) },
    findings: findings.map((finding) => anchor(finding, scope.checkout)),
  }
  writeState(current.store, state)
  dropOldStates(dirname(current.store))

  return { saved: true, findings: findings.length, unparsed }
}

function storePath(checkout, pullRequest) {
  const branch = git(checkout, ['branch', '--show-current']).trim()
  if (!pullRequest && !branch) return null

  // Worktrees of one repository share its common directory, and so its history.
  const commonDir = realpathSync(git(checkout, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim())
  const repository = basename(commonDir) === '.git' ? basename(dirname(commonDir)) : basename(commonDir)
  const directory = `${repository}-${hash(commonDir).slice(0, REPO_HASH_LENGTH)}`

  // An encoded branch name never holds a "#", so no branch can take a pull request's file.
  const name = pullRequest ? `pr#${encodeURIComponent(pullRequest)}` : encodeURIComponent(branch)
  return join(stateRoot(), directory, `${name}.json`)
}

function stateRoot() {
  if (process.env.CODE_REVIEW_STATE_DIR) return process.env.CODE_REVIEW_STATE_DIR
  return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'code-review')
}

function fingerprint(scope, store) {
  return { store, rules: rulesDigest(scope), digests: digestChange(scope) }
}

// The conventions note is worded anew by every run, so its sources are compared instead.
function rulesDigest({ checkout, spec, spec_focus: focus, hookify }) {
  const pluginRules = ['references', 'skills/cr-scan/SKILL.md', 'agents/scanner.md'].flatMap((name) => filesUnder(PLUGIN, name))
  const rootRules = ROOT_RULES.flatMap((name) => filesUnder(checkout, name))
  const nestedRules = nestedRulePaths(checkout).map((path) => ({ name: path, path: join(checkout, path) }))
  // Named by role: the same file has another absolute path in every worktree.
  const specs = spec ? [{ name: 'spec', path: spec }] : []
  const hookifyRules = (hookify ?? []).map((path) => ({ name: `hookify/${basename(path)}`, path }))

  const contents = new Map([...pluginRules, ...rootRules, ...nestedRules, ...specs, ...hookifyRules].map(({ name, path }) => [name, contentHash(path)]))
  return hash(JSON.stringify([[...contents].sort(([a], [b]) => (a < b ? -1 : 1)), focus ?? null]))
}

function nestedRulePaths(checkout) {
  const listing = ['ls-files', '--cached', '--others', '--exclude-standard', '--full-name', '-z', '--', ...NESTED_RULES]
  return git(checkout, listing, { literalPaths: false }).split('\0').filter(Boolean)
}

// A pull request may commit directory links that loop or lead out of the checkout, so each directory is
// walked once and only inside the root.
function filesUnder(root, name, walked = new Set()) {
  const path = join(root, name)
  if (!existsSync(path)) return []
  if (!statSync(path).isDirectory()) return [{ name, path }]

  const directory = realpathSync(path)
  if (walked.has(directory) || !directory.startsWith(realpathSync(root) + sep)) return []

  walked.add(directory)
  return readdirSync(path).flatMap((entry) => filesUnder(root, `${name}/${entry}`, walked))
}

function contentHash(path) {
  try {
    // A pull request may commit a link to a device, which would be read without end.
    return statSync(path).isFile() ? hash(readFileSync(path)) : null
  } catch {
    return null
  }
}

function currentPath(context) {
  return join(context, 'digests.json')
}

function readCurrent(context) {
  const path = currentPath(context)
  return existsSync(path) ? readJson(path) : null
}

// A damaged history costs one full review, never the review itself.
function readEarlier(store) {
  try {
    const state = JSON.parse(readFileSync(store, 'utf8'))
    return state.reads && Array.isArray(state.findings) ? state : null
  } catch {
    return null
  }
}

function newForAnyLens(scope, current, earlier) {
  const ownLists = scope.lenses.active.filter(({ lens }) => !isExternalReview(lens))
  return new Set(ownLists.flatMap(({ lens, files }) => files.filter((path) => isNew(path, lens, current, earlier))))
}

function isNew(path, lens, current, earlier) {
  const read = earlier.reads[path]
  return read?.digest !== current.digests[path] || !read.lenses.includes(lens)
}

function narrowEntry(entry, current, earlier, newFiles) {
  const isExternal = isExternalReview(entry.lens)
  const files = entry.files.filter((path) => (isExternal ? newFiles.has(path) : isNew(path, entry.lens, current, earlier)))
  if (isExternal) return { ...entry, files }

  const judged = new Set(files)
  return { ...entry, files, context_files: entry.files.filter((path) => !judged.has(path)) }
}

function isIdleLens({ lens, files }) {
  return files.length === 0 && !isExternalReview(lens)
}

function readsStillValid(earlier, current) {
  return earlier?.rules === current.rules ? earlier.reads : {}
}

function readsOf(context, current, earlier) {
  const valid = readsStillValid(earlier, current)
  const reads = {}
  for (const [path, digest] of Object.entries(current.digests)) {
    const before = valid[path]?.digest === digest ? valid[path].lenses : []
    reads[path] = { digest, lenses: [...before] }
  }

  for (const { lens, files } of filesReadWhole(context)) {
    for (const path of files) if (reads[path] && !reads[path].lenses.includes(lens)) reads[path].lenses.push(lens)
  }
  return reads
}

// A secret's finding text may quote it, and a hash of its line can be guessed, so neither is stored.
function anchor({ lines, ...finding }, checkout) {
  if (SECRET_RULE.test(finding.rule)) return { ...finding, text: null, sites: [] }

  const code = codeLines(checkout, finding.path)
  const sites = lines.map(([first, last]) => {
    const cited = code.filter(({ number }) => number >= first && number <= last)
    return { first, last, hashes: cited.map((line) => line.hash) }
  })
  return { ...finding, sites }
}

function relocate({ sites, ...finding }, checkout) {
  // A range that held only blank lines, or none, has nothing to look for.
  const comparable = sites.filter(({ hashes }) => hashes.length > 0)
  const was = sites.map(({ first, last }) => [first, last])
  if (comparable.length === 0) return { ...finding, site: 'unknown', lines: was }

  const code = codeLines(checkout, finding.path)
  const found = comparable.map((site) => findSite(site, code))
  return found.every(Boolean) ? { ...finding, site: 'unchanged', lines: found } : { ...finding, site: 'changed', lines: was }
}

// The same lines may occur more than once; the copy nearest to the old place is the likely one.
function findSite({ first, hashes }, code) {
  const starts = code
    .map((_, i) => i)
    .filter((i) => hashes.every((lineHash, offset) => code[i + offset]?.hash === lineHash))
    .sort((a, b) => Math.abs(code[a].number - first) - Math.abs(code[b].number - first))
  if (starts.length === 0) return null

  return [code[starts[0]].number, code[starts[0] + hashes.length - 1].number]
}

function codeLines(checkout, path) {
  const file = join(checkout, path)
  if (!existsSync(file) || !statSync(file).isFile()) return []

  return readFileSync(file, 'utf8')
    .split('\n')
    .map((line, i) => ({ number: i + 1, code: line.replace(/\s+/g, '') }))
    .filter(({ code }) => code !== '')
    .map(({ number, code }) => ({ number, hash: hash(code) }))
}

function writeState(store, state) {
  mkdirSync(dirname(store), { recursive: true, mode: 0o700 })
  const draft = `${store}.${process.pid}.tmp`
  writeFileSync(draft, JSON.stringify(state), { mode: 0o600 })
  renameSync(draft, store)
}

function dropOldStates(directory) {
  const oldest = Date.now() - MAX_AGE_MS
  for (const name of readdirSync(directory)) {
    const file = join(directory, name)
    // Another review may rename its draft between the listing and this check.
    const stats = statSync(file, { throwIfNoEntry: false })
    if (stats && stats.mtimeMs < oldest) rmSync(file, { force: true })
  }
}

function dateOf(timestamp) {
  return timestamp.slice(0, 10)
}
