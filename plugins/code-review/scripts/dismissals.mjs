// Keeps the findings a user left on purpose, one committed file each, and hands the merge those that still count.
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, normalize, sep } from 'node:path'
import { git } from './change_diffs.mjs'
import { citedHashes, codeLines } from './code_lines.mjs'
import { parseEntry, refusal, renderEntry, renewEntry, settle } from './dismissal_entries.mjs'
import { lineRanges } from './report_findings.mjs'
import { commandArgument, commandOperands, contextArgument, fail, optionalArgument, readJson, writeJson } from './review_context.mjs'
import { branchStorePath, dateOf, readCurrent, readEarlier, storePath, writeState } from './review_history.mjs'
import { isAncestor } from './stack_sources.mjs'

const DEFAULT_DIR = '.ai/code-review/dismissed'
// An agent copies ids into a shell command, so a file whose name holds anything else is no entry.
const ENTRY_FILE = /^\w[\w.-]*\.md$/
const USAGE = 'usage: dismissals.mjs match|record --context <dir> [--dir <path>], or list|renew|delete [<id>…] [--checkout <path>] [--dir <path>] [--pr <number>]'

const today = dateOf(new Date().toISOString())
const directory = dismissalsDirectory()

const commands = { match, record, list, renew, delete: remove }
const run = commands[commandArgument()] ?? fail(USAGE)
console.log(JSON.stringify(run(), null, 1))

// Called once the lens outputs exist: a Scanner that saw the dismissals would stop looking there.
function match() {
  const context = contextArgument()
  const scope = readJson(join(context, 'scope.json'))
  const isRelevant = relevanceOf(context, scope)

  const entries = trustedEntries(scope, readCurrent(context)?.store)
    .filter((entry) => entry.unreadable || isRelevant(entry.path))
    .map((entry) => settle(entry, scope.checkout, today))
  const active = entries.filter(({ stopReason }) => !stopReason)
  const stopped = entries.filter(({ stopReason }) => stopReason)

  writeJson(join(context, 'dismissed.json'), {
    entries: active.map(({ id, family, rule, path, site, lines, anchor, reason }) => ({ id, family, rule, path, site, lines, anchor, reason })),
    stopped: stopped.map(({ id, path = null, stopReason }) => ({ id, path, why: stopReason })),
  })
  return { directory, entries: active.length, stopped: stopped.length }
}

function record() {
  const context = contextArgument()
  const { checkout } = readJson(join(context, 'scope.json'))
  const requests = readJson(join(context, 'dismiss.json')).map((request) => ({ ...request, lines: lineRanges(request.lines ?? '') }))

  const refused = []
  const recorded = []
  for (const request of requests) {
    const why = whyNotRecorded(request, checkout)
    if (why) refused.push({ path: request.path, rule: request.rule, why })
    else recorded.push(writeEntry(request, checkout))
  }

  const store = readCurrent(context)?.store
  return {
    recorded: recorded.map(({ id, file, anchor }) => ({ id, file, anchor })),
    refused,
    remembered: recorded.length > 0 && remember(store, recorded),
    git_ignored: recorded.length > 0 && isGitIgnored(checkout, recorded[0].file),
  }
}

function list() {
  const checkout = checkoutArgument()
  const entries = localEntries(checkout).map((entry) => settle(entry, checkout, today))
  return {
    directory,
    entries: entries.map(({ id, family, rule, path, anchor, by, date, review_after, reason, stopReason }) =>
      ({ id, family, rule, path, anchor, by, date, review_after, reason, status: stopReason ?? 'active' })),
  }
}

function renew() {
  const checkout = checkoutArgument()
  const renewed = []
  const refused = []

  for (const entry of namedEntries(checkout)) {
    const file = entryFile(checkout, entry.id)
    const content = renewEntry(readFileSync(file, 'utf8'), today)
    const { stopReason, review_after, digest } = settle(parseEntry(entry.id, content), checkout, today)
    if (stopReason) {
      refused.push({ id: entry.id, why: stopReason })
      continue
    }

    writeFileSync(file, content)
    renewed.push({ id: entry.id, review_after, digest })
  }

  const remembered = renewed.length > 0 && remember(storePath(checkout, optionalArgument('pr')), renewed)
  return { renewed: renewed.map(({ id, review_after }) => ({ id, review_after })), refused, remembered }
}

function remove() {
  const checkout = checkoutArgument()
  const deleted = namedEntries(checkout).map(({ id }) => id)
  for (const id of deleted) rmSync(entryFile(checkout, id))
  return { deleted }
}

function dismissalsDirectory() {
  const wanted = normalize(optionalArgument('dir')?.trim() || DEFAULT_DIR).replace(/\/+$/, '')
  // An option the user never saved arrives as its own placeholder.
  const isUnsaved = wanted.startsWith('${')
  const leavesCheckout = isAbsolute(wanted) || /^\.{1,2}(\/|$)/.test(wanted)
  return isUnsaved || leavesCheckout ? DEFAULT_DIR : wanted
}

function relevanceOf(context, scope) {
  const inScope = new Set([...scope.files, ...(scope.skipped ?? [])].map(({ path }) => path))
  const outputs = [...scope.lenses.active.map(({ lens }) => `${lens}.md`), 'earlier.json']
    .map((name) => join(context, name))
    .filter((path) => existsSync(path))
    .map((path) => readFileSync(path, 'utf8'))
  return (path) => inScope.has(path) || outputs.some((output) => cites(output, path))
}

function cites(output, path) {
  const literal = path.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
  return new RegExp(`(?<![\\w./-])${literal}(?![\\w-]|\\.\\w)`).test(output)
}

// Entries come from the commit the change is compared with, so a change cannot silence its own review. In a
// stack that is the trunk: the layers below are not merged either. The exception is an entry this user recorded
// or renewed on any layer the review covers or stands on, until somebody edits it.
function trustedEntries({ checkout, base, stack }, store) {
  const local = localEntries(checkout)
  const layers = [...(stack?.below ?? []), ...(stack?.whole ? [stack.current] : [])].filter(({ branch }) => branch)
  const layerStores = layers.flatMap(({ branch, pr }) => [branchStorePath(checkout, branch), pr && storePath(checkout, String(pr))])
  const remembered = [store, ...layerStores].map((path) => (path && readEarlier(path)?.dismissals) || {})
  const own = local.filter(({ id, digest }) => digest && remembered.some((digests) => digests[id] === digest))

  // An entry deleted in the checkout stops counting at once: that can only bring a finding back.
  const present = new Set(local.map(({ id }) => id))
  const ownIds = new Set(own.map(({ id }) => id))
  const fromBase = committedEntries(checkout, trustedCommit({ checkout, base, stack })).filter(({ id }) => present.has(id) && !ownIds.has(id))
  return [...own, ...fromBase]
}

function trustedCommit({ checkout, base, stack }) {
  const compared = base ?? 'HEAD'
  // Local branches are a guess: what looks like a layer may be a shared branch that teammates merge into.
  if (!stack || stack.source === 'ancestry') return compared

  // The lowest pull request may start from a branch nobody merged, and then its base lies inside the change.
  return isAncestor(checkout, stack.trunk_base, compared) ? stack.trunk_base : compared
}

function committedEntries(checkout, commit) {
  const listing = git(checkout, ['ls-tree', '-z', '--name-only', '--full-tree', commit, `${directory}/`])
  return listing.split('\0').filter(isEntryFile).map((path) => parseEntry(idOf(path), git(checkout, ['show', `${commit}:${path}`])))
}

function localEntries(checkout) {
  const path = entriesPath(checkout)
  if (!existsSync(path)) return []

  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isEntryFile(entry.name))
    .map(({ name }) => parseEntry(idOf(name), readFileSync(join(path, name), 'utf8')))
}

function namedEntries(checkout) {
  const entries = new Map(localEntries(checkout).map((entry) => [entry.id, entry]))
  const ids = [...new Set(commandOperands())]
  const unknown = ids.filter((id) => !entries.has(id))
  if (ids.length === 0) fail(USAGE)
  if (unknown.length > 0) fail(`no dismissal named ${unknown.join(', ')} in ${directory}`)
  return ids.map((id) => entries.get(id))
}

function whyNotRecorded(request, checkout) {
  const { path, lines, reason } = request
  if (!reason?.trim()) return 'no reason given'

  const code = codeLines(checkout, path)
  const citesCode = lines.length > 0 && lines.every((range) => citedHashes(code, range).length > 0)
  return refusal(request) ?? (citesCode ? null : 'its lines hold no code to recognise it by')
}

function writeEntry(request, checkout) {
  const content = renderEntry({ ...request, by: gitUser(checkout), today }, checkout)
  const id = freeId(request, checkout)
  mkdirSync(entriesPath(checkout), { recursive: true })
  writeFileSync(entryFile(checkout, id), content, { flag: 'wx' })

  const { anchor, digest } = parseEntry(id, content)
  return { id, file: `${directory}/${id}.md`, anchor, digest }
}

function freeId({ path, rule }, checkout) {
  const stem = `${basename(path, extname(path))}-${rule}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  let id = stem
  for (let n = 2; existsSync(entryFile(checkout, id)); n += 1) id = `${stem}-${n}`
  return id
}

// False when there is no saved review to remember it in, or the sandbox refuses the write.
function remember(store, entries) {
  const state = store && readEarlier(store)
  if (!state) return false

  const digests = Object.fromEntries(entries.map(({ id, digest }) => [id, digest]))
  try {
    writeState(store, { ...state, dismissals: { ...state.dismissals, ...digests } })
    return true
  } catch {
    return false
  }
}

function gitUser(checkout) {
  try {
    return git(checkout, ['config', 'user.name']).trim()
  } catch {
    return 'unknown'
  }
}

function isGitIgnored(checkout, path) {
  try {
    // check-ignore fails on literal pathspecs, and the catch would read that as "not ignored".
    git(checkout, ['check-ignore', '--quiet', path], { literalPaths: false })
    return true
  } catch {
    return false
  }
}

function checkoutArgument() {
  return git(optionalArgument('checkout') ?? '.', ['rev-parse', '--show-toplevel']).trim()
}

function entryFile(checkout, id) {
  return join(entriesPath(checkout), `${id}.md`)
}

// A pull request may commit the directory, or a parent of it, as a link that leads out of the checkout.
function entriesPath(checkout) {
  const path = join(checkout, directory)
  const isInside = (realpathSync(nearestExisting(path)) + sep).startsWith(realpathSync(checkout) + sep)
  return isInside ? path : fail(`${directory} leads out of the checkout`)
}

function nearestExisting(path) {
  return existsSync(path) ? path : nearestExisting(dirname(path))
}

function isEntryFile(path) {
  return ENTRY_FILE.test(basename(path))
}

function idOf(path) {
  return basename(path, '.md')
}
