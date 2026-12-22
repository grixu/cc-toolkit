#!/usr/bin/env node
// Deterministic completeness checks for a deep-research report (Markdown or HTML).
//
//   node grade.mjs <report.md|report.html> [--case <dir>] [--check-links]
//
// Prints one JSON object. Without --check-links it makes no network calls. With it, every URL is probed (HEAD,
// then GET; redirects followed) and "live" ([url, status] pairs; 0 = no response) and "broken" (non-2xx) are added.
// <dir>/case.json is optional: { "officialDomains": ["docs.github.com", ...], "docHosts": ["docs.github.com"] }.
// officialShare stays null without officialDomains; docPages defaults to hosts starting with "docs.".
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const REQUIRED_SECTIONS = ['answer', 'findings', 'contradictions', 'open-questions', 'follow-ups', 'sources', 'confidence']
const OPTIONAL_SECTIONS = ['comparison']
const FINAL_SECTIONS = ['sources', 'confidence']

// Order matters: the first entry with a matching alias names the heading ("Follow-up questions" is follow-ups, not open-questions).
const SECTION_ALIASES = [
  ['sources', ['sources', 'references', 'bibliography', 'zrodla', 'zrodlo']],
  ['confidence', ['confidence', 'method', 'pewnosc', 'metoda']],
  ['follow-ups', ['follow up', 'followup', 'dalsze pytania', 'nastepne kroki']],
  ['open-questions', ['open questions', 'open issues', 'unresolved', 'otwarte kwestie', 'otwarte pytania', 'luki']],
  ['contradictions', ['contradiction', 'conflict', 'sprzeczno']],
  ['comparison', ['comparison', 'decision table', 'tabela', 'compare']],
  ['findings', ['findings', 'ustalenia', 'detailed results']],
  ['answer', ['answer', 'tl dr', 'tldr', 'executive summary', 'summary', 'odpowiedz', 'bottom line']],
]
const SECTION_KEYS = new Set([...REQUIRED_SECTIONS, ...OPTIONAL_SECTIONS])

const STOPWORDS = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'on', 'at', 'for', 'and', 'or', 'is', 'are', 'with', 'per', 'by', 'it', 'as', 'be', 'vs', 'this', 'that', 'from', 'if'])
const PERIOD_UNITS = new Set(['month', 'year'])
const FENCE_RE = /^\s*(`{3}|~{3})/
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
const OPTIONAL_END_TAGS = new Set(['p', 'li', 'td', 'th', 'tr', 'dt', 'dd', 'option', 'thead', 'tbody', 'tfoot', 'head', 'body', 'html'])
const CITATION_RE = /\[(\d+(?:\s*[,\u2013-]\s*\d+)*)\](?!\()/g
const SOURCE_ENTRY_RE = /^\s*(?:[-*+]\s+)?(?:\[(\d+)\]:?|(\d+)[.)])\s+(.*)$/
const LAST_LINE_CHARS = 160
const SHORT_LINE_WORDS = 6
const LINK_TIMEOUT_MS = 15000
const LINK_CONCURRENCY = 8
const USER_AGENT = 'deep-research-grade/1.0'

const NUMBER = '(?:\\d{1,3}(?:[ \\u00a0\\u202f,.]\\d{3})+(?:[.,]\\d+)?(?!\\d)|\\d+(?:[.,]\\d+)?)'
const PER = '(?:\\s?(?:\\/|per\\s)\\s?([a-z]+))?'
const UNIT_WORDS = '%|gib|gb|mb|tb|vcpus?|cpus?|cores?|ms|minutes?|minuty|minut|mins?|hours?|godzin\\w*|h|days?|dni|months?|mies\\w*|users?|seats?|usd|eur|pln|zł'
const CURRENCY_FIRST = '([$€£])\\s?(' + NUMBER + ')(k\\b)?' + PER
const NUMBER_FIRST = '(?<![\\p{L}\\d.,])(' + NUMBER + ')(k)?\\s?(' + UNIT_WORDS + ')(?![\\p{L}\\d])' + PER
const QUANTITY_RE = new RegExp(CURRENCY_FIRST + '|' + NUMBER_FIRST, 'giu')
const NUMBER_RE = new RegExp(NUMBER, 'g')
const NUMBER_TOLERANCE = 1e-9
const CURRENCY_CODES = { $: 'usd', '€': 'eur', '£': 'gbp', 'zł': 'pln' }

export function gradeReport(raw, { kind = detectKind(raw), officialDomains = null, docHosts = null } = {}) {
  const text = kind === 'html' ? htmlToText(raw) : raw
  const lines = text.split('\n')
  const sections = parseSections(lines)
  const tables = parseTables(lines)
  const urlList = unique(extractUrls(kind === 'html' ? decodeEntities(raw) : raw))
  const sources = parseSources(lines, sections.sources)

  const report = {
    kind,
    words: text.split(/\s+/).filter(Boolean).length,
    urls: urlList.length,
    officialShare: officialShare(urlList, officialDomains),
    docPages: urlList.filter((url) => isDocHost(hostOf(url), docHosts)).length,
    tables: tables.length > 0,
    refsSection: Boolean(sections.sources),
    lastLine: lastLine(text),
    sections: sectionCoverage(sections),
    citations: checkCitations(lines, sections.sources, sources),
    truncation: detectTruncation(raw, kind, text, sections),
    numericConsistency: checkNumericConsistency(sections.answer, tables),
    duplicateUrls: duplicateSourceUrls(sections.sources),
    urlList,
  }
  return summarize(report)
}

export async function checkLinks(urls, { timeoutMs = LINK_TIMEOUT_MS, concurrency = LINK_CONCURRENCY } = {}) {
  const live = new Array(urls.length)
  let next = 0
  const worker = async () => {
    while (next < urls.length) {
      const index = next++
      live[index] = [urls[index], await probe(urls[index], timeoutMs)]
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker))
  return live
}

export function withLinkCheck(report, live) {
  const broken = live.filter(([, status]) => status < 200 || status > 299)
  return summarize({ ...report, live, broken: broken.length })
}

function summarize(report) {
  const problems = [
    ...report.sections.missing.map((key) => 'missing-section:' + key),
    ...report.citations.unresolved.map((n) => 'unresolved-citation:[' + n + ']'),
    ...report.truncation.reasons.map((reason) => 'truncated:' + reason),
    ...report.numericConsistency.mismatches.map((m) => 'numeric-mismatch:' + m.answer),
    ...(report.live ?? []).filter(([, status]) => status < 200 || status > 299).map(([url]) => 'broken-link:' + url),
  ]
  const warnings = [
    ...report.citations.unusedSources.map((n) => 'unused-source:[' + n + ']'),
    ...report.duplicateUrls.map((url) => 'duplicate-url:' + url),
  ]
  return { ...report, complete: problems.length === 0, problems, warnings }
}

function detectKind(raw) {
  return /^\s*(<!doctype|<html|<[a-z][\w-]*[\s>])/i.test(raw) ? 'html' : 'markdown'
}

function unique(items) {
  return [...new Set(items)]
}

// URLs

function extractUrls(text) {
  const candidates = text.match(/https?:\/\/[^\s<>"'`\]]+/g) ?? []
  return candidates.map(trimUrl).filter((url) => /^https?:\/\/[^/]+/.test(url))
}

function trimUrl(url) {
  let end = url
  while (/[.,;:!?*_]$/.test(end) || (end.endsWith(')') && count(end, ')') > count(end, '('))) end = end.slice(0, -1)
  return end
}

function count(text, char) {
  return text.split(char).length - 1
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

function matchesDomain(host, domain) {
  return host === domain || host.endsWith('.' + domain)
}

function officialShare(urlList, officialDomains) {
  if (!officialDomains?.length || urlList.length === 0) return null
  const official = urlList.filter((url) => officialDomains.some((domain) => matchesDomain(hostOf(url), domain)))
  return Math.round((official.length / urlList.length) * 100) / 100
}

function isDocHost(host, docHosts) {
  return docHosts ? docHosts.some((domain) => matchesDomain(host, domain)) : host.startsWith('docs.')
}

function normalizeUrl(url) {
  return url.replace(/#.*$/, '').replace(/\/+$/, '').replace(/^(https?:\/\/[^/]+)/i, (origin) => origin.toLowerCase())
}

function duplicateSourceUrls(sourcesSection) {
  if (!sourcesSection) return []
  const lineCounts = new Map()
  for (const line of sourcesSection.lines) {
    for (const url of unique(extractUrls(line).map(normalizeUrl))) lineCounts.set(url, (lineCounts.get(url) ?? 0) + 1)
  }
  return [...lineCounts].filter(([, lineCount]) => lineCount > 1).map(([url]) => url)
}

// Sections

function sectionKey(title) {
  const normalized = normalizeText(title)
  return SECTION_ALIASES.find(([, aliases]) => aliases.some((alias) => normalized.includes(alias)))?.[0] ?? null
}

function normalizeText(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function parseSections(lines) {
  const headings = findHeadings(lines)
  const sections = {}
  headings.forEach((heading, index) => {
    if (!heading.key || hasContent(sections[heading.key])) return
    const next = headings.slice(index + 1).find((candidate) => candidate.level <= heading.level)
    const end = next?.line ?? lines.length
    sections[heading.key] = { title: heading.title, start: heading.line + 1, end, lines: lines.slice(heading.line + 1, end) }
  })
  return sections
}

function hasContent(section) {
  return Boolean(section?.lines.some((line) => line.trim()))
}

function findHeadings(lines) {
  const headings = []
  let inFence = false
  lines.forEach((line, index) => {
    if (FENCE_RE.test(line)) inFence = !inFence
    if (inFence) return
    const heading = parseHeadingLine(line)
    if (heading) headings.push({ ...heading, line: index })
  })
  return headings
}

function parseHeadingLine(line) {
  const marker = line.match(/^@@section:(\S+)$/)
  if (marker) return { level: 2, title: marker[1], key: marker[1] }

  const atx = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
  if (atx) return { level: atx[1].length, title: atx[2], key: sectionKey(atx[2]) }

  const bold = line.match(/^\*\*([^*]+?)\*\*:?\s*$/)
  const boldKey = bold && sectionKey(bold[1])
  return boldKey ? { level: 7, title: bold[1], key: boldKey } : null
}

function sectionCoverage(sections) {
  return {
    present: [...SECTION_KEYS].filter((key) => sections[key]),
    missing: REQUIRED_SECTIONS.filter((key) => !sections[key]),
    optionalMissing: OPTIONAL_SECTIONS.filter((key) => !sections[key]),
  }
}

// Citations

function parseSources(lines, sourcesSection) {
  const entryLines = [...(sourcesSection?.lines ?? []), ...lines.filter((line) => /^\s*\[\d+\]:\s/.test(line))]
  const sources = new Map()
  for (const line of entryLines) {
    const entry = line.match(SOURCE_ENTRY_RE)
    if (entry) sources.set(Number(entry[1] ?? entry[2]), entry[3])
  }
  return sources
}

function checkCitations(lines, sourcesSection, sources) {
  const cited = citedNumbers(bodyLines(lines, sourcesSection))
  const defined = [...sources.keys()].sort((a, b) => a - b)
  return {
    cited,
    sources: defined,
    unresolved: cited.filter((n) => !sources.has(n)),
    unusedSources: defined.filter((n) => !cited.includes(n)),
  }
}

function bodyLines(lines, sourcesSection) {
  let inFence = false
  return lines.filter((line, index) => {
    if (FENCE_RE.test(line)) inFence = !inFence
    const inSources = sourcesSection && index >= sourcesSection.start && index < sourcesSection.end
    return !inFence && !FENCE_RE.test(line) && !inSources && !/^\s*\[\d+\]:\s/.test(line)
  })
}

function citedNumbers(lines) {
  const numbers = new Set()
  for (const line of lines) {
    for (const match of line.replace(/`[^`]*`/g, '').matchAll(CITATION_RE)) expandCitation(match[1]).forEach((n) => numbers.add(n))
  }
  return [...numbers].sort((a, b) => a - b)
}

function expandCitation(group) {
  return group.split(',').flatMap((part) => {
    const [from, to] = part.split(/[\u2013-]/).map((n) => Number(n.trim()))
    if (to === undefined) return [from]
    return Array.from({ length: Math.max(0, Math.min(to - from + 1, 200)) }, (_, offset) => from + offset)
  })
}

// Truncation

function lastLine(text) {
  return text.trim().slice(-LAST_LINE_CHARS).replace(/\n/g, ' | ')
}

function detectTruncation(raw, kind, text, sections) {
  const reasons = []
  if (hasUnclosedFence(text)) reasons.push('unclosed-code-fence')
  if (kind === 'html' && hasUnclosedTag(raw)) reasons.push('unclosed-tag')
  const ending = endingProblem(text)
  if (ending) reasons.push(ending)
  const missingFinalSections = FINAL_SECTIONS.filter((key) => !sections[key])
  if (missingFinalSections.length) reasons.push('missing-final-sections')
  return { truncated: reasons.length > 0, reasons, missingFinalSections }
}

function hasUnclosedFence(text) {
  return text.split('\n').filter((line) => FENCE_RE.test(line)).length % 2 === 1
}

function hasUnclosedTag(html) {
  const markup = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
  if (/<[^>]*$/.test(markup)) return true

  const open = []
  for (const [, closing, name, selfClosing] of markup.matchAll(/<(\/?)([a-z][a-z0-9-]*)\b[^>]*?(\/?)>/gi)) {
    const tag = name.toLowerCase()
    if (VOID_TAGS.has(tag) || selfClosing) continue
    if (!closing) open.push(tag)
    else if (open.includes(tag)) open.length = open.lastIndexOf(tag)
  }
  return open.some((tag) => !OPTIONAL_END_TAGS.has(tag))
}

function endingProblem(text) {
  const last = text.trim().split('\n').at(-1)?.trim() ?? ''
  if (!last) return null
  if (/^#{1,6}\s/.test(last)) return 'ends-on-heading'
  if (/^[|>]/.test(last) || FENCE_RE.test(last) || /^[-*_]{3,}$/.test(last)) return null
  if (/https?:\/\/\S+$/.test(last)) return null

  const prose = last.replace(/[*_~`]+$/, '')
  const unfinished = /[\p{L}\p{N},;:(\-\u2013\u2014/&]$/u.test(prose)
  const isListItem = /^([-*+]|\d+[.)])\s/.test(last)
  const isShort = prose.split(/\s+/).length < SHORT_LINE_WORDS
  return unfinished && !isListItem && !isShort ? 'ends-mid-sentence' : null
}

// Numeric consistency between the Answer prose and the tables

function checkNumericConsistency(answerSection, tables) {
  if (!answerSection) return { quantities: 0, mismatches: [] }

  const rows = tables.flatMap(([headers, ...body]) => body.map((cells) => toTableRow(cells, headers)))
  const answerQuantities = answerSentences(answerSection.lines).flatMap((sentence) =>
    withContext(sentence).map((quantity) => ({ ...quantity, sentence })),
  )
  const mismatches = answerQuantities.flatMap((quantity) => {
    if (rows.some((row) => row.quantities.some((candidate) => sameQuantity(quantity, candidate)))) return []
    const described = rowsDescribing(rows, quantity.segment)
    const comparable = (row) => quantitiesAbout(row, quantity.sentence).filter((candidate) => candidate.unit === quantity.unit)
    const matching = (described.length ? described : rowsDescribing(rows, quantity.sentence)).filter((row) => comparable(row).length > 0)
    if (!matching.length || matching.some((row) => listsAsAlternative(row, quantity))) return []
    return [{
      answer: quantity.raw,
      sentence: quantity.sentence.slice(0, 160),
      rows: matching.map((row) => row.label),
      table: matching.flatMap((row) => comparable(row).map((candidate) => candidate.raw)),
    }]
  })
  return { quantities: answerQuantities.length, mismatches }
}

function withContext(sentence) {
  let segmentStart = 0
  return extractQuantities(sentence).map((quantity) => {
    const segment = sentence.slice(segmentStart, quantity.end)
    segmentStart = quantity.end
    return { ...quantity, segment }
  })
}

function parseTables(lines) {
  const tables = []
  let current = null
  let inFence = false
  for (const line of lines) {
    if (FENCE_RE.test(line)) inFence = !inFence
    const isRow = !inFence && /^\s*\|/.test(line)
    if (!isRow) {
      current = null
      continue
    }
    if (!current) tables.push((current = []))
    if (!/^[\s|:-]+$/.test(line) || !line.includes('-')) current.push(splitRow(line))
  }
  return tables
}

function splitRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|\s*$/, '').split(/(?<!\\)\|/).map((cell) => cell.trim())
}

function toTableRow(cells, headers) {
  const columns = cells.slice(1).map((cell, index) => ({ subject: tokens(headers[index + 1] ?? ''), quantities: extractQuantities(cell) }))
  return { label: cells[0], tokens: tokens(cells[0]), quantities: cells.flatMap(extractQuantities), columns }
}

// A row holds one value per column, and each column is a subject of its own (a product, a plan): a sentence that
// names some of them is compared with their cells only, so one product's 12 months is not another's 14.
function quantitiesAbout(row, sentence) {
  const sentenceTokens = new Set(tokens(sentence))
  const sharedBySeveral = (token) => row.columns.filter((column) => column.subject.includes(token)).length > 1
  const named = row.columns.filter((column) => column.subject.some((token) => sentenceTokens.has(token) && !sharedBySeveral(token)))
  return named.length ? named.flatMap((column) => column.quantities) : row.quantities
}

// A row often lists more than its base figure: the tiers above it, a plan's allowance, the volume the row is worked
// out for. A number the answer takes from that list is in the table, though not as the first figure of its kind.
function listsAsAlternative(row, quantity) {
  const sameNumber = (value) => Math.abs(value - quantity.value) <= NUMBER_TOLERANCE * Math.max(1, Math.abs(quantity.value))
  const inLabel = (row.label.match(NUMBER_RE) ?? []).some((written) => sameNumber(parseNumber(written)))
  return inLabel || quantitiesAbout(row, quantity.sentence).some((candidate) => sameNumber(candidate.value) && sameUnitOrRateUnread(candidate.unit, quantity.unit))
}

// "$13.90 (8XL) per cluster-hour" reads as plain dollars beside "$13.90 per cluster-hour", so a rate only one side
// carries is no difference; dollars per GB and dollars per hour still are.
function sameUnitOrRateUnread(a, b) {
  const [baseA, rateA] = a.split('/')
  const [baseB, rateB] = b.split('/')
  return baseA === baseB && (!rateA || !rateB || rateA === rateB)
}

function answerSentences(lines) {
  return lines
    .filter((line) => !/^\s*\|/.test(line))
    .map(stripMarkdown)
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=\S)/))
    .map((sentence) => sentence.trim())
    .filter(Boolean)
}

function stripMarkdown(line) {
  return line
    .replace(/\[(\d+(?:\s*[,\u2013-]\s*\d+)*)\]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6})\s+/, '')
    .replace(/[*_`]/g, '')
}

function rowsDescribing(rows, sentence) {
  const sentenceTokens = new Set(tokens(sentence))
  const scored = rows
    .map((row) => ({ row, overlap: row.tokens.filter((token) => sentenceTokens.has(token)).length }))
    .filter(({ row, overlap }) => overlap >= 2 || (overlap > 0 && overlap === row.tokens.length))
  const best = Math.max(0, ...scored.map(({ overlap }) => overlap))
  return scored.filter(({ overlap }) => overlap === best).map(({ row }) => row)
}

function tokens(text) {
  const words = normalizeText(stripMarkdown(text)).split(' ')
  return unique(words.filter((word) => /[a-z]/.test(word) && !STOPWORDS.has(word)).map((word) => (word.length > 4 ? word.replace(/s$/, '') : word)))
}

function extractQuantities(text) {
  return [...text.matchAll(QUANTITY_RE)].map((match) => {
    const [raw, currency, currencyNumber, currencyThousands, currencyPer, number, thousands, unitWord, per] = match
    const value = parseNumber(currencyNumber ?? number) * ((currencyThousands ?? thousands) ? 1000 : 1)
    const base = currency ? CURRENCY_CODES[currency] : normalizeUnit(unitWord)
    const rate = normalizeUnit(currencyPer ?? per ?? '')
    return { raw: raw.trim(), end: match.index + raw.length, value, unit: rate && !PERIOD_UNITS.has(rate) ? base + '/' + rate : base }
  })
}

function parseNumber(text) {
  const compact = text.replace(/[\s\u00a0\u202f]/g, '')
  const hasDot = compact.includes('.')
  const hasComma = compact.includes(',')
  if (hasDot && hasComma) {
    const decimalSeparator = compact.lastIndexOf('.') > compact.lastIndexOf(',') ? '.' : ','
    const thousandsSeparator = decimalSeparator === '.' ? ',' : '.'
    return parseFloat(compact.split(thousandsSeparator).join('').replace(decimalSeparator, '.'))
  }
  if (!hasComma) return parseFloat(compact)

  const isThousands = /^\d{1,3}(,\d{3})+$/.test(compact) && !compact.startsWith('0,')
  return parseFloat(isThousands ? compact.replace(/,/g, '') : compact.replace(',', '.'))
}

function normalizeUnit(word) {
  const unit = word.toLowerCase()
  if (!unit) return ''
  if (unit === 'zł') return 'pln'
  if (unit === 'gib') return 'gb'
  if (/^min/.test(unit)) return 'min'
  if (/^(hour|h$|godz)/.test(unit)) return 'h'
  if (/^(day|dni)/.test(unit)) return 'day'
  if (/^(month|mies|mo$)/.test(unit)) return 'month'
  if (/^(year|yr|rok)/.test(unit)) return 'year'
  if (/^(vcpu|cpu|core)/.test(unit)) return 'cpu'
  if (/^(user|seat)/.test(unit)) return 'user'
  return unit
}

function sameQuantity(a, b) {
  return a.unit === b.unit && Math.abs(a.value - b.value) <= NUMBER_TOLERANCE * Math.max(1, Math.abs(a.value))
}

// HTML -> line-based text (headings as "#", table rows as "| a | b |", citations as "[n]", numbered sources as "[n] title url")

function htmlToText(html) {
  const withoutNoise = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '')
  const text = [dropPageFooter, markCitationChips, markSourceItems, markSections, markHeadings, markTables, markLists, markBlocks]
    .reduce((current, transform) => transform(current), withoutNoise)
    .replace(/<[^>]+>/g, '')
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((line, index, all) => line || all[index - 1])
    .join('\n')
}

// The generator's attribution line has no sentence end and is not report content.
function dropPageFooter(html) {
  return html.replace(/<footer\b[^>]*\bclass="[^"]*\bdr-footer\b[^"]*"[^>]*>[\s\S]*?<\/footer>/gi, '')
}

// A chip nests a tooltip with the source's title and host; only its number is the citation.
function markCitationChips(html) {
  return html.replace(/<a\b([^>]*\bhref\s*=\s*"#src-(\d+)"[^>]*)>[\s\S]*?<\/a>/gi, (chip, attributes, number) =>
    hasClass(attributes, 'dr-cite') ? '[' + number + ']' : chip,
  )
}

function markSourceItems(html) {
  return html.replace(/<li\b([^>]*\bid\s*=\s*"src-(\d+)"[^>]*)>([\s\S]*?)<\/li>/gi, (item, attributes, number, content) =>
    hasClass(attributes, 'dr-source') ? '\n[' + number + '] ' + sourceTitleAndUrl(content) + '\n' : item,
  )
}

function sourceTitleAndUrl(content) {
  const link = content.match(/<a\b[^>]*\bhref\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a>/i)
  if (!link) return content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

  const [, href, title] = link
  const url = href.startsWith('#') ? '' : ' ' + href
  return title.replace(/<[^>]+>/g, '').trim() + url
}

function hasClass(attributes, className) {
  const classList = attributes.match(/\bclass\s*=\s*"([^"]*)"/i)?.[1] ?? ''
  return classList.split(/\s+/).includes(className)
}

function markSections(html) {
  return html.replace(/<(section|div|article|aside)\b([^>]*)>/gi, (_, __, attributes) => {
    const key = attributes.match(/\b(?:data-section|id)\s*=\s*["']([^"']+)["']/i)?.[1]
    return SECTION_KEYS.has(key) ? '\n@@section:' + key + '\n' : '\n'
  })
}

function markHeadings(html) {
  return html
    .replace(/<h([1-6])\b[^>]*>/gi, (_, level) => '\n' + '#'.repeat(Number(level)) + ' ')
    .replace(/<\/h[1-6]>/gi, '\n')
}

function markTables(html) {
  return html
    .replace(/<tr\b[^>]*>/gi, '\n| ')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<\/tr>/gi, '\n')
}

function markLists(html) {
  const lists = []
  return html.replace(/<(\/?)(ol|ul|li)\b([^>]*)>/gi, (_, closing, name, attributes) => {
    const tag = name.toLowerCase()
    if (tag !== 'li') {
      if (closing) lists.pop()
      else lists.push({ ordered: tag === 'ol', counter: 0 })
      return '\n'
    }
    if (closing) return '\n'

    const list = lists.at(-1)
    if (list) list.counter += 1
    const explicit = attributes.match(/\b(?:id|data-source|data-n)\s*=\s*["'](?:src-|source-|ref-)?(\d+)["']/i)?.[1]
    if (explicit) return '\n[' + explicit + '] '
    return list?.ordered ? '\n' + list.counter + '. ' : '\n- '
  })
}

function markBlocks(html) {
  return html.replace(/<\/?(p|div|section|article|aside|br|blockquote|pre|tbody|thead|table|ul|ol)\b[^>]*>/gi, '\n')
}

function decodeEntities(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (entity, name) => named[name.toLowerCase()] ?? entity)
}

// Link checking

async function probe(url, timeoutMs) {
  let status = 0
  for (const method of ['HEAD', 'GET']) {
    status = await requestStatus(url, method, timeoutMs)
    if (status >= 200 && status <= 299) return status
  }
  return status
}

async function requestStatus(url, method, timeoutMs) {
  try {
    const response = await fetch(url, { method, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': USER_AGENT } })
    await response.body?.cancel()
    return response.status
  } catch {
    return 0
  }
}

// CLI

function parseArgs(argv) {
  const options = { report: null, caseDir: null, checkLinks: false }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--case') options.caseDir = argv[++i]
    else if (argv[i] === '--check-links') options.checkLinks = true
    else if (!argv[i].startsWith('--') && !options.report) options.report = argv[i]
    else throw new Error('unknown argument: ' + argv[i])
  }
  if (!options.report) throw new Error('usage: node grade.mjs <report.(md|html)> [--case <dir>] [--check-links]')
  return options
}

function readCaseConfig(caseDir) {
  const configPath = caseDir && join(caseDir, 'case.json')
  return configPath && existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {}
}

async function main() {
  const { report: reportPath, caseDir, checkLinks: shouldCheckLinks } = parseArgs(process.argv.slice(2))
  const kind = extname(reportPath).toLowerCase() === '.html' ? 'html' : undefined
  const config = readCaseConfig(caseDir)
  let report = gradeReport(readFileSync(reportPath, 'utf8'), { kind, officialDomains: config.officialDomains, docHosts: config.docHosts })
  if (shouldCheckLinks) report = withLinkCheck(report, await checkLinks(report.urlList))
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(error.message + '\n')
    process.exit(2)
  })
}
