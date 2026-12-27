#!/usr/bin/env node
// The run's state on disk. The workflow script has no filesystem, so it hands over ids and verdicts only; claim text,
// URLs and dates are read here from the files the retrievers and save-page.mjs wrote.
//
//   node state.mjs build <outDir> <partsDir> --parts <fingerprint,...> --expect <fingerprint>
//       writes state.json and synthesis-input.json; append-only on extend
//   node state.mjs head <state.json> [--to <outDir>/run/head.json]
//       prints what a run extending this report needs
//
// Both print one JSON object with a "fingerprint" the workflow recomputes, so a mangled relay is caught, not trusted.
// build checks --expect before it touches anything, and a second build of decisions already committed returns the
// first result unchanged: the workflow may retry without knowing whether its last attempt landed.
//
// A model copies the decisions to disk, and a long copy slips. So they arrive as small files, each a JSON object of
// its own, found by the fingerprint of its content and never by its name: a damaged part is reported by its position
// and written again under another name, and the rest is not copied twice.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { findingHash, fnv1a, isSafeId } from './lib/text.mjs'

export const SCHEMA_VERSION = 1
const VERIFIED = 'verified'
const CONFLICT_GAP_PREFIX = 'Sources contradict each other on: '
const SIZE_ORDER = ['small', 'medium', 'large']
const FINGERPRINT_RE = /^[0-9a-f]{8}$/
const MAX_CLOSER_SLIPS = 3
const CLOSERS_RE = /^[\]}\s]+$/
const MISSING_CLOSERS = ['}', ']}', '}}', ']}}']

export function buildState(outDir, decisions, { expected = null } = {}) {
  const fingerprint = fnv1a(JSON.stringify(decisions))
  if (expected && expected !== fingerprint) throw new Error('the decisions file has fingerprint ' + fingerprint + ', the workflow sent ' + expected + '; nothing was written')

  const statePath = join(outDir, 'state.json')
  const onDisk = existsSync(statePath) ? readJson(statePath) : null
  if (onDisk?.last_build?.fingerprint === fingerprint) return onDisk.last_build.result

  const prior = decisions.extend ? priorState(onDisk, statePath, decisions.base) : null
  const run = (prior?.runs ?? 0) + 1
  const retrieval = new RetrievalFiles(outDir)
  const sources = [...(prior?.sources ?? []), ...newSources(outDir, decisions, prior, retrieval)]
  const nByPage = new Map(sources.map((source) => [source.page_id, source.n]))
  const added = newClaims(decisions, prior, retrieval, nByPage, run)
  const claims = [...(prior?.claims ?? []), ...added.claims]

  const result = {
    ok: true,
    run,
    sources: sources.length,
    claims: claims.length,
    verified: claims.filter((claim) => claim.status === VERIFIED).length,
    skipped: added.skipped,
    fingerprint,
  }
  const state = {
    schema_version: SCHEMA_VERSION,
    question: prior?.question ?? decisions.question,
    lang: decisions.lang ?? prior?.lang ?? 'en',
    size: decisions.size,
    today: decisions.today ?? '',
    runs: run,
    rounds: (prior?.rounds ?? 0) + (decisions.rounds ?? 0),
    sub_questions: [...closedLater(prior?.sub_questions ?? [], decisions, run), ...newSubQuestions(decisions, prior, run)],
    sources,
    claims,
    conflicts: [...settledLater(prior?.conflicts ?? [], decisions), ...(decisions.conflicts ?? [])],
    open_gaps: openGaps(decisions, prior),
    followups: decisions.followups ?? [],
    method: decisions.method ?? {},
    methods: [...priorMethods(prior), { run, question: runQuestion(decisions), ...decisions.method }],
    history: [...(prior?.history ?? []), { run, question: runQuestion(decisions), size: decisions.size, rounds: decisions.rounds ?? 0, today: decisions.today ?? '' }],
    last_build: { fingerprint, result },
  }

  mkdirSync(outDir, { recursive: true })
  if (prior) snapshot(outDir, prior.runs)
  replaceTogether([
    [statePath, state],
    [join(outDir, 'synthesis-input.json'), synthesisInput(state, run, prior !== null)],
  ])
  return result
}

// texts: what the files of the parts folder hold, in any order. A text that is no JSON, or no wanted part, is skipped.
export function assembleDecisions(texts, fingerprints) {
  const wanted = new Set(fingerprints)
  const found = new Map()
  for (const text of texts) {
    const part = wantedPart(text, wanted)
    if (part) found.set(fnv1a(JSON.stringify(part)), part)
  }

  const missing = fingerprints.flatMap((fingerprint, index) => (found.has(fingerprint) ? [] : [index]))
  if (missing.length) return { decisions: null, missing }
  return { decisions: mergeParts(fingerprints.map((fingerprint) => found.get(fingerprint))), missing }
}

// A copy that closes the object once more than the original did, or once less, is the same part with a slip at its
// end, and the copier repeats that slip on every retry. The fingerprint decides: a reading is taken only when it is
// exactly a part the workflow sent.
function wantedPart(text, wanted) {
  const copied = text.trim()
  const readings = [copied, ...closerSlips(copied)]
  return readings.map(parsedOrNull).find((part) => isRecord(part) && wanted.has(fnv1a(JSON.stringify(part)))) ?? null
}

function closerSlips(copied) {
  const dropped = Array.from({ length: MAX_CLOSER_SLIPS }, (unused, n) => copied.slice(0, copied.length - n - 1)).filter((shorter) => CLOSERS_RE.test(copied.slice(shorter.length)))
  const added = MISSING_CLOSERS.map((closers) => copied + closers)
  return [...dropped, ...added]
}

function parsedOrNull(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// A list cut across parts continues where the part before left it; any other field is in one part only.
function mergeParts(parts) {
  const decisions = {}
  for (const part of parts) {
    for (const [field, value] of Object.entries(part)) {
      decisions[field] = Array.isArray(value) && Array.isArray(decisions[field]) ? [...decisions[field], ...value] : value
    }
  }
  return decisions
}

export function readHead(statePath) {
  const state = readJson(statePath)
  if (state.schema_version !== SCHEMA_VERSION) return { ok: false, error: 'state.json has schema_version ' + state.schema_version + ', this plugin reads ' + SCHEMA_VERSION }

  const head = {
    ok: true,
    question: state.question,
    lang: state.lang,
    size: reportSize(state),
    runs: state.runs,
    rounds: state.rounds,
    next_source: maxOf(state.sources.map((source) => source.n)) + 1,
    next_claim: maxOf(state.claims.map((claim) => idNumber(claim.id))) + 1,
    next_sub_question: maxOf(state.sub_questions.map((subQuestion) => idNumber(subQuestion.id))) + 1,
    sub_questions: state.sub_questions.map(({ id, question, closed }) => ({ id, question, closed: Boolean(closed) })),
    open_gaps: state.open_gaps ?? [],
    pages: state.sources.map(({ n, page_id }) => ({ n, page_id })),
  }
  return { ...head, fingerprint: headFingerprint(head) }
}

// state.size is the last run's size; a narrow follow-up must not shrink the cap every later one gets.
function reportSize(state) {
  const sizes = [state.size, ...(state.history ?? []).map((run) => run.size)]
  return SIZE_ORDER.findLast((size) => sizes.includes(size)) ?? state.size
}

// Every field the extending run acts on, so a relay that drops or rewrites one is caught.
export function headFingerprint(head) {
  const pages = head.pages.map((page) => page.n + '|' + page.page_id)
  const subQuestions = head.sub_questions.map((item) => item.id + '|' + item.question + '|' + Boolean(item.closed))
  return fnv1a([head.question, head.size, head.runs, head.rounds, head.next_source, head.next_claim, head.next_sub_question, ...pages, ...subQuestions, ...head.open_gaps].join('\n'))
}

function priorState(onDisk, statePath, base) {
  if (!onDisk) throw new Error('extend: no state.json at ' + statePath)
  if (onDisk.schema_version !== SCHEMA_VERSION) throw new Error('extend: state.json has schema_version ' + onDisk.schema_version)
  if (base && base.runs !== onDisk.runs) throw new Error('extend: state.json is at run ' + onDisk.runs + ', this run started from run ' + base.runs + '; nothing was written')
  return onDisk
}

// The synthesizer rewrites report.json after this, so the copy is what the artifact check compares the new report with.
function snapshot(outDir, priorRun) {
  if (!Number.isInteger(priorRun)) throw new Error('extend: state.json has no run number')
  const dir = join(outDir, 'snapshots')
  mkdirSync(dir, { recursive: true })
  for (const name of ['state', 'report']) {
    const from = join(outDir, name + '.json')
    if (existsSync(from)) copyFileSync(from, join(dir, name + '-run' + priorRun + '.json'))
  }
}

// Both files are complete on disk before either replaces its predecessor: a crash leaves the old pair or the new one.
function replaceTogether(files) {
  for (const [path, content] of files) writeFileSync(path + '.tmp', JSON.stringify(content, null, 2) + '\n')
  for (const [path] of files) renameSync(path + '.tmp', path)
}

function newSources(outDir, decisions, prior, retrieval) {
  const taken = new Map((prior?.sources ?? []).map((source) => [source.n, source.page_id]))
  const known = new Set(taken.values())

  return (decisions.sources ?? []).filter((source) => !known.has(source.page_id)).flatMap((source) => {
    if (taken.has(source.n)) throw new Error('source id ' + source.n + ' is already ' + taken.get(source.n) + '; ids are append-only')
    const metaPath = isSafeId(source.page_id) ? join(outDir, 'pages', source.page_id + '.json') : null
    // A page that was never saved has no URL to cite; its claims are then skipped as having no source.
    if (!metaPath || !existsSync(metaPath)) return []
    taken.set(source.n, source.page_id)
    known.add(source.page_id)

    const meta = readJson(metaPath)
    const reported = retrieval.source(source.key) ?? {}
    return [{
      n: source.n,
      page_id: source.page_id,
      url: meta.final_url,
      requested_url: meta.requested_url,
      title: reported.title || meta.final_url,
      tier: reported.trust_tier || 'community',
      accessed: meta.accessed,
      published: reported.published || '',
      status: meta.status,
    }]
  })
}

// A claim whose evidence cannot be found again exactly as it was checked is left out and reported, never persisted
// with other text and never a reason to lose the whole run.
function newClaims(decisions, prior, retrieval, nByPage, run) {
  const taken = new Set((prior?.claims ?? []).map((claim) => claim.id))
  const claims = []
  const skipped = []

  for (const decided of decisions.claims ?? []) {
    if (taken.has(decided.id)) throw new Error('claim id ' + decided.id + ' already exists; ids are append-only')
    taken.add(decided.id)

    const finding = retrieval.finding(decided.key)
    const source = retrieval.source(decided.key)
    const n = source ? (nByPage.get(source.page_id) ?? null) : null
    const reason = skipReason(decided, finding, source, n)
    if (reason) {
      skipped.push({ id: decided.id, reason })
      continue
    }
    claims.push({
      id: decided.id,
      key: decided.key,
      run,
      sub_question: decided.sub_question,
      source: n,
      status: decided.status,
      critical: Boolean(decided.critical),
      panel: decided.panel ?? null,
      text: finding.claim,
      quote: finding.quote ?? '',
      date: finding.date ?? '',
      ...(finding.value ? { value: finding.value } : {}),
      ...(finding.recency_change ? { recency_change: true } : {}),
      ...(decided.code_checked === false ? { code_checked: false } : {}),
    })
  }
  return { claims, skipped }
}

function skipReason(decided, finding, source, n) {
  if (!finding || !source) return 'no retrieval file holds ' + decided.key
  if (decided.hash && decided.hash !== findingHash(finding, source.page_id)) return 'the finding on disk is not the one that was checked'
  if (decided.status === VERIFIED && n === null) return 'its page was never saved, so it has no source'
  return null
}

// An earlier sub-question stays as it was asked; a later run that answers it only marks it closed.
function closedLater(subQuestions, decisions, run) {
  const answered = new Set(decisions.resolved_sub_questions ?? [])
  return subQuestions.map((subQuestion) => (answered.has(subQuestion.id) && !subQuestion.closed ? { ...subQuestion, closed: true, closed_in_run: run } : subQuestion))
}

function newSubQuestions(decisions, prior, run) {
  const taken = new Set((prior?.sub_questions ?? []).map((subQuestion) => subQuestion.id))
  return (decisions.sub_questions ?? []).map((subQuestion) => {
    if (taken.has(subQuestion.id)) throw new Error('sub-question id ' + subQuestion.id + ' already exists; ids are append-only')
    taken.add(subQuestion.id)
    return { ...subQuestion, run }
  })
}

function runQuestion(decisions) {
  return decisions.run_question ?? decisions.question
}

// A state written before every run's method was kept holds the last run's method only.
function priorMethods(prior) {
  if (!prior) return []
  if (prior.methods) return prior.methods
  return prior.method ? [{ run: prior.runs, question: prior.history?.at(-1)?.question ?? prior.question, ...prior.method }] : []
}

// An earlier gap stays open until a run says it resolved it: a follow-up on another topic must not erase it.
// The workflow words an open conflict's gap this way, so answering the gap settles the conflict.
function settledLater(conflicts, decisions) {
  const resolved = new Set(decisions.resolved_gaps ?? [])
  return conflicts.map((conflict) => conflict.status === 'open' && resolved.has(CONFLICT_GAP_PREFIX + conflict.topic) ? { ...conflict, status: 'resolved' } : conflict)
}

function openGaps(decisions, prior) {
  const resolved = new Set(decisions.resolved_gaps ?? [])
  const carried = (prior?.open_gaps ?? []).filter((gap) => !resolved.has(gap))
  return [...new Set([...carried, ...(decisions.open_gaps ?? [])])]
}

class RetrievalFiles {
  #dir
  #files = new Map()

  constructor(outDir) {
    this.#dir = join(outDir, 'retrieval')
  }

  source(key) {
    const [stem, sourceIndex] = String(key ?? '').split('/')
    return this.#load(stem)[Number(sourceIndex)] ?? null
  }

  finding(key) {
    const findingIndex = String(key ?? '').split('/')[2]
    return this.source(key)?.findings?.[Number(findingIndex)] ?? null
  }

  #load(stem) {
    if (!this.#files.has(stem)) this.#files.set(stem, isSafeId(stem) ? readSources(join(this.#dir, stem + '.json')) : [])
    return this.#files.get(stem)
  }
}

function readSources(path) {
  try {
    const sources = readJson(path).sources
    return Array.isArray(sources) ? sources : []
  } catch {
    return []
  }
}

// Only verified claims and the sources behind them: what the writer never sees, it cannot state as fact.
function synthesisInput(state, run, extending) {
  const claims = state.claims.filter((claim) => claim.status === VERIFIED && claim.source !== null)
  const cited = new Set(claims.map((claim) => claim.source))
  return {
    question: state.question,
    run_question: state.history.at(-1).question,
    lang: state.lang,
    today: state.today,
    size: state.size,
    extending,
    run,
    sub_questions: state.sub_questions,
    claims: claims.map(({ id, run: claimRun, sub_question, source, text, quote, date, value, critical, code_checked }) => ({ id, new: claimRun === run, sub_question, source, text, quote, date, value, critical, code_checked })),
    sources: state.sources.filter((source) => cited.has(source.n)).map(({ n, title, url, tier, accessed, published }) => ({ n, title, url, tier, accessed, published })),
    conflicts: state.conflicts,
    open_gaps: state.open_gaps,
    followups: state.followups,
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function idNumber(id) {
  return Number(String(id).replace(/\D/g, '')) || 0
}

function maxOf(numbers) {
  return numbers.reduce((max, n) => Math.max(max, n), 0)
}

// A path a model typed: it has to be the run's own, inside the report folder.
function runPath(outDir, path) {
  const dir = resolve(outDir, 'run')
  const file = resolve(path)
  if (!file.startsWith(dir + sep)) throw new Error('the path must be in ' + dir)
  return file
}

// The earlier questions and gaps came from the web: with --to they go to a file, and only the fingerprint is printed
// to the agent that holds the shell.
function stashHead(statePath, target) {
  const head = readHead(statePath)
  if (!head.ok) return head

  const file = runPath(dirname(resolve(statePath)), target)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(head, null, 2) + '\n')
  return { ok: true, fingerprint: head.fingerprint }
}

function buildFromParts(outDir, partsDir, fingerprints, expected) {
  if (![expected, ...fingerprints].every((fingerprint) => FINGERPRINT_RE.test(fingerprint))) throw new Error('a fingerprint is eight hex digits')

  const { decisions, missing } = assembleDecisions(partTexts(runPath(outDir, partsDir)), fingerprints)
  // No text of a damaged part is printed: it came from the web, and the agent that reads this holds a shell.
  if (missing.length) return { ok: false, missing, error: missing.length + ' of ' + fingerprints.length + ' parts of the decisions are missing or damaged; nothing was written' }
  return buildState(outDir, decisions, { expected })
}

function partTexts(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => readFileSync(join(dir, name), 'utf8'))
}

function main() {
  const [command, first, second, flag, value, lastFlag, lastValue, extra] = process.argv.slice(2)
  if (command === 'head' && first && second === '--to' && flag && value === undefined) return stashHead(first, flag)
  if (command === 'build' && first && second && flag === '--parts' && value && lastFlag === '--expect' && lastValue && extra === undefined) return buildFromParts(first, second, value.split(','), lastValue)
  if (command === 'head' && first && second === undefined) return readHead(first)
  throw new Error('usage: node state.mjs build <outDir> <partsDir> --parts <fingerprint,...> --expect <fingerprint> | head <state.json> [--to <file>]')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(JSON.stringify(main()) + '\n')
  } catch (error) {
    // Printed, not thrown: the agent relays stdout, and the workflow needs the reason to decide on a retry.
    process.stdout.write(JSON.stringify({ ok: false, error: error.message }) + '\n')
    process.exit(1)
  }
}
