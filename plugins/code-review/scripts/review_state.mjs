// Remembers what the last review of a branch read and found, so the next one can judge only what is new.
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { digestChange, git, hash } from './change_diffs.mjs'
import { filesReadWhole } from './coverage.mjs'
import { parseReport } from './report_findings.mjs'
import { EXTERNAL_REVIEWS, commandArgument, contextArgument, fail, optionalArgument, readJson, writeJson } from './review_context.mjs'

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT_RULES = ['CODING_STANDARDS.md', 'CODING_STANDARDS.local.md', 'CONTRIBUTING.md', 'CLAUDE.md', 'AGENTS.md', '.cursor/rules', '.claude/rules']
const NESTED_RULES = ['CLAUDE.md', 'AGENTS.md', '.claude/rules/*.md'].map((name) => `:(glob)**/${name}`)
const MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000
const REPO_HASH_LENGTH = 8

const commands = { delta, narrow, save }
const run = commands[commandArgument()] ?? fail('usage: review_state.mjs delta|narrow|save --context <dir> [--pr <number>]')
console.log(JSON.stringify(run(contextArgument())))

function delta(context) {
  const scope = readJson(join(context, 'scope.json'))
  if (!scope.diff_args) return { history: 'none', reason: 'a review of named paths keeps no history' }

  const store = storePath(scope.checkout, optionalArgument('pr'))
  if (!store) return { history: 'none', reason: 'the checkout is on no branch' }

  const history = { store, rules: rulesDigest(scope), digests: digestChange(scope) }
  writeJson(join(context, 'history.json'), history)

  const earlier = readEarlier(store)
  if (!earlier) return { history: 'first' }

  return {
    history: 'earlier',
    at: earlier.at,
    base_changed: earlier.base === scope.base ? null : { from: earlier.base, to: scope.base },
    rules_changed: earlier.rules !== history.rules,
    new_files: newForAnyLens(scope, history, earlier).size,
    total_files: Object.keys(history.digests).length,
    open_findings: earlier.findings.length,
  }
}

function narrow(context) {
  const scope = readJson(join(context, 'scope.json'))
  if (scope.incremental) return { narrowed: false, reason: 'scope.json is already narrowed' }

  const history = readHistory(context)
  const earlier = history && readEarlier(history.store)
  if (!earlier) return { narrowed: false, reason: 'no earlier review' }
  if (earlier.rules !== history.rules) return { narrowed: false, reason: 'the rules changed since the last review' }

  const since = dateOf(earlier.at)
  const newFiles = newForAnyLens(scope, history, earlier)
  const entries = scope.lenses.active.map((entry) => narrowEntry(entry, history, earlier, newFiles))
  const incremental = { since, new: newFiles.size, total: Object.keys(history.digests).length }
  const findings = earlier.findings.map((finding) => relocate(finding, scope.checkout))

  scope.lenses.active = entries.filter(({ files }) => files.length > 0)
  scope.lenses.inactive.push(...entries.filter(isIdleLens).map(({ lens }) => ({ lens, reason: `nothing new since ${since}` })))
  writeJson(join(context, 'earlier.json'), { since, findings })
  writeJson(join(context, 'scope.json'), { ...scope, incremental })

  return { narrowed: true, ...incremental, active: scope.lenses.active.map(({ lens }) => lens), open_findings: findings.length }
}

function save(context) {
  const history = readHistory(context)
  if (!history) return { saved: false, reason: 'no history.json in the context directory' }

  const report = join(context, 'cr-report.md')
  if (!existsSync(report)) return { saved: false, reason: 'no cr-report.md in the context directory' }

  const scope = readJson(join(context, 'scope.json'))
  const earlier = readEarlier(history.store)
  const at = new Date().toISOString()
  const { findings, unparsed } = parseReport(readFileSync(report, 'utf8'), dateOf(at))
  const elsewhere = (earlier?.findings ?? []).filter(({ path }) => !(path in history.digests) && !findings.some((finding) => finding.path === path))

  const state = {
    at,
    base: scope.base,
    rules: history.rules,
    reads: { ...readsStillValid(earlier, history), ...readsOf(context, history, earlier) },
    findings: [...elsewhere, ...findings.map((finding) => anchor(finding, scope.checkout))],
  }
  writeState(history.store, state)
  dropOldStates(dirname(history.store))

  return { saved: true, findings: state.findings.length, unparsed }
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

// The conventions note is worded anew by every run, so its sources are compared instead.
function rulesDigest({ checkout, spec, spec_focus: focus, hookify }) {
  const pluginRules = ['references', 'skills/cr-scan/SKILL.md', 'agents/scanner.md'].flatMap((name) => filesUnder(PLUGIN, name))
  const rootRules = ROOT_RULES.flatMap((name) => filesUnder(checkout, name))
  const nestedRules = nestedRulePaths(checkout).map((path) => ({ name: path, path: join(checkout, path) }))
  const inputs = [spec, ...(hookify ?? [])].filter(Boolean).map((path) => ({ name: path, path }))

  const contents = new Map([...pluginRules, ...rootRules, ...nestedRules, ...inputs].map(({ name, path }) => [name, contentHash(path)]))
  return hash(JSON.stringify([[...contents].sort(([a], [b]) => (a < b ? -1 : 1)), focus ?? null]))
}

function nestedRulePaths(checkout) {
  const listing = ['ls-files', '--cached', '--others', '--exclude-standard', '--full-name', '-z', '--', ...NESTED_RULES]
  return git(checkout, listing, { literalPaths: false }).split('\0').filter(Boolean)
}

function filesUnder(root, name) {
  const path = join(root, name)
  if (!existsSync(path)) return []
  if (statSync(path).isFile()) return [{ name, path }]
  return readdirSync(path).flatMap((entry) => filesUnder(root, `${name}/${entry}`))
}

function contentHash(path) {
  try {
    return hash(readFileSync(path))
  } catch {
    return null
  }
}

function readHistory(context) {
  const path = join(context, 'history.json')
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

function newForAnyLens(scope, history, earlier) {
  const ownLists = scope.lenses.active.filter(({ lens }) => !EXTERNAL_REVIEWS.includes(lens))
  return new Set(ownLists.flatMap(({ lens, files }) => files.filter((path) => isNew(path, lens, history, earlier))))
}

function isNew(path, lens, history, earlier) {
  const read = earlier.reads[path]
  return read?.digest !== history.digests[path] || !read.lenses.includes(lens)
}

function narrowEntry(entry, history, earlier, newFiles) {
  const isExternal = EXTERNAL_REVIEWS.includes(entry.lens)
  const files = entry.files.filter((path) => (isExternal ? newFiles.has(path) : isNew(path, entry.lens, history, earlier)))
  if (isExternal) return { ...entry, files }

  const judged = new Set(files)
  return { ...entry, files, context_files: entry.files.filter((path) => !judged.has(path)) }
}

function isIdleLens({ lens, files }) {
  return files.length === 0 && !EXTERNAL_REVIEWS.includes(lens)
}

function readsStillValid(earlier, history) {
  return earlier?.rules === history.rules ? earlier.reads : {}
}

function readsOf(context, history, earlier) {
  const valid = readsStillValid(earlier, history)
  const reads = {}
  for (const [path, digest] of Object.entries(history.digests)) {
    const before = valid[path]?.digest === digest ? valid[path].lenses : []
    reads[path] = { digest, lenses: [...before] }
  }

  for (const { lens, files } of filesReadWhole(context)) {
    for (const path of files) if (reads[path] && !reads[path].lenses.includes(lens)) reads[path].lenses.push(lens)
  }
  return reads
}

// The store keeps hashes of the cited lines, never the code, and nothing at all of a secret.
function anchor({ lines, ...finding }, checkout) {
  if (finding.rule === 'secret-in-source') return { ...finding, text: null, sites: [] }

  const code = codeLines(checkout, finding.path)
  const sites = lines.map(([first, last]) => {
    const cited = code.filter(({ number }) => number >= first && number <= last)
    return { first, last, hashes: cited.map((line) => line.hash) }
  })
  return { ...finding, sites }
}

function relocate({ sites, ...finding }, checkout) {
  const code = codeLines(checkout, finding.path)
  const found = sites.map((site) => findSite(site, code))
  const isUnchanged = sites.length > 0 && found.every(Boolean)
  const was = sites.map(({ first, last }) => [first, last])

  if (isUnchanged) return { ...finding, site: 'unchanged', lines: found }
  return { ...finding, site: sites.some(({ hashes }) => hashes.length > 0) ? 'changed' : 'unknown', lines: was }
}

// The same lines may occur more than once; the copy nearest to the old place is the likely one.
function findSite({ first, hashes }, code) {
  if (hashes.length === 0) return null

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
    if (statSync(file).mtimeMs < oldest) unlinkSync(file)
  }
}

function dateOf(timestamp) {
  return timestamp.slice(0, 10)
}
