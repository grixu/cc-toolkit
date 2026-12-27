#!/usr/bin/env node
// Code check of what the retrievers wrote: is each quoted span in the saved page, does the source still answer, is the
// claim a repeat. No model judges anything here and nothing is fetched: page status comes from save-page.mjs.
//
//   node check-findings.mjs <outDir> --round <n> [--page <k>]   every retrieval/r<n>-*.json, written whole to
//                                                               checks/r<n>.json; prints page k (default 1)
//   node check-findings.mjs <outDir> --file <path>              one retriever's own file, before it hands its findings in
//
// Prints { round, sources: [{ key, page_id, link }], findings: [{ key, span, hash, duplicate_of? }] }; with --round
// also { page, pages, fingerprint }, the fingerprint covering that page's entries.
//   key   "<file stem>/<source index>" and "<file stem>/<source index>/<finding index>"
//   link  ok | blocked (answered, not 2xx, or no answer) | dead (404, 410) | unsaved (no page was saved)
//   span  page (in the fetched page) | excerpt (only in the retriever's own excerpt, and only when the fetch gave no
//         usable page) | missing | no-quote
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { checkFingerprint, containsSpan, findingHash, isSafeId, squash } from './lib/text.mjs'

const DEAD_STATUSES = new Set([404, 410])
const RETRIEVAL_FILE_RE = /^r(\d+)-\d+\.json$/
// A 2xx page with less text than this came back as a shell that renders in the browser.
const MIN_PAGE_CHARS = 200
const USABLE_SPANS = new Set(['page', 'excerpt'])
const LOST_LINKS = new Set(['dead', 'unsaved'])
// A model relays each page to the workflow, and a long list comes back empty or cut more often than a short one.
const PAGE_FINDINGS = 30
const USAGE = 'usage: node check-findings.mjs <outDir> (--round <n> [--page <k>] | --file <path>)'

export function checkRound(outDir, round) {
  const files = retrievalFiles(outDir)
  const seen = new Map()
  for (const file of files.filter((candidate) => candidate.round < round)) checkFile(outDir, file.path, seen)

  const checked = files.filter((file) => file.round === round).map((file) => checkFile(outDir, file.path, seen))
  return { round, sources: checked.flatMap((result) => result.sources), findings: checked.flatMap((result) => result.findings) }
}

// Sources stay whole: a page closes once it holds PAGE_FINDINGS findings or more.
export function pagesOf({ round, sources, findings }, pageFindings = PAGE_FINDINGS) {
  const groups = [{ sources: [], findings: [] }]
  for (const source of sources) {
    if (groups.at(-1).findings.length >= pageFindings) groups.push({ sources: [], findings: [] })
    groups.at(-1).sources.push(source)
    groups.at(-1).findings.push(...findings.filter((finding) => finding.key.startsWith(source.key + '/')))
  }
  return groups.map((group, index) => {
    const page = { round, page: index + 1, pages: groups.length, ...group }
    return { ...page, fingerprint: checkFingerprint(page) }
  })
}

export function checkFile(outDir, path, seen = new Map()) {
  const stem = basename(path, '.json')
  const sources = []
  const findings = []

  readSources(path).forEach((source, sourceIndex) => {
    const page = loadPage(outDir, source?.page_id)
    const sourceKey = stem + '/' + sourceIndex
    // Printed for a caller with a shell, so an id that is not save-page's own form is not echoed.
    sources.push({ key: sourceKey, page_id: isSafeId(source?.page_id) ? source.page_id : null, link: page.link })

    const sourceFindings = Array.isArray(source?.findings) ? source.findings : []
    sourceFindings.forEach((finding, findingIndex) => {
      const key = sourceKey + '/' + findingIndex
      const identity = (source?.page_id ?? sourceKey) + '\n' + squash(finding?.claim).toLowerCase()
      const span = spanOf(finding, page)
      const duplicateOf = seen.get(identity)
      // Only evidence that held can stand for the claim: a later finding with a quote that is on the page must not be
      // dropped as a repeat of one whose quote was not.
      if (!duplicateOf && USABLE_SPANS.has(span) && !LOST_LINKS.has(page.link)) seen.set(identity, key)
      findings.push({ key, span, hash: findingHash(finding ?? {}, source?.page_id), ...(duplicateOf ? { duplicate_of: duplicateOf } : {}) })
    })
  })
  return { sources, findings }
}

function retrievalFiles(outDir) {
  const dir = join(outDir, 'retrieval')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => RETRIEVAL_FILE_RE.test(name))
    .sort()
    .map((name) => ({ path: join(dir, name), round: Number(name.match(RETRIEVAL_FILE_RE)[1]) }))
    .sort((a, b) => a.round - b.round)
}

function readSources(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return Array.isArray(parsed?.sources) ? parsed.sources : []
  } catch {
    return []
  }
}

function loadPage(outDir, id) {
  const metaPath = isSafeId(id) ? join(outDir, 'pages', id + '.json') : null
  if (!metaPath || !existsSync(metaPath)) return { link: 'unsaved', text: '', excerpt: '' }

  const status = JSON.parse(readFileSync(metaPath, 'utf8')).status
  return {
    link: DEAD_STATUSES.has(status) ? 'dead' : status >= 200 && status <= 299 ? 'ok' : 'blocked',
    text: readIfExists(join(outDir, 'pages', id + '.txt')),
    excerpt: readIfExists(join(outDir, 'pages', id + '.excerpt.md')),
  }
}

function readIfExists(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

function spanOf(finding, page) {
  if (!squash(finding?.quote)) return 'no-quote'
  if (containsSpan(page.text, finding.quote)) return 'page'
  // The excerpt is the retriever's own copy, so it counts only where code could not read the page.
  const fetchGaveNoPage = page.link !== 'ok' || squash(page.text).length < MIN_PAGE_CHARS
  if (fetchGaveNoPage && containsSpan(page.excerpt, finding.quote)) return 'excerpt'
  return 'missing'
}

function parseArgs(argv) {
  const [outDir, mode, value, ...rest] = argv
  if (outDir && mode === '--round' && /^\d+$/.test(value ?? '')) return { outDir, round: Number(value), page: pageNumber(rest) }
  if (outDir && mode === '--file' && value) return { outDir, file: retrievalFile(outDir, value) }
  throw new Error(USAGE)
}

function pageNumber([flag, value]) {
  if (flag === undefined) return 1
  if (flag === '--page' && /^[1-9]\d*$/.test(value ?? '')) return Number(value)
  throw new Error(USAGE)
}

function retrievalFile(outDir, path) {
  const dir = resolve(outDir, 'retrieval')
  const file = resolve(path)
  if (!file.startsWith(dir + sep)) throw new Error('--file must be a file in ' + dir)
  return file
}

function main() {
  const { outDir, round, page, file } = parseArgs(process.argv.slice(2))
  if (file) {
    process.stdout.write(JSON.stringify(checkFile(outDir, file)) + '\n')
    return
  }
  const result = checkRound(outDir, round)
  mkdirSync(join(outDir, 'checks'), { recursive: true })
  writeFileSync(join(outDir, 'checks', 'r' + round + '.json'), JSON.stringify(result, null, 2) + '\n')
  const pages = pagesOf(result)
  if (page > pages.length) throw new Error('round ' + round + ' has ' + pages.length + ' page(s); --page ' + page + ' is past the last')
  process.stdout.write(JSON.stringify(pages[page - 1]) + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exit(2)
  }
}
