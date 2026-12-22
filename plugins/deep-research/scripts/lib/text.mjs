// Shared by the scripts the workflow's agents run. The workflow script cannot import, so it carries its own copy of
// `fnv1a` and `squash`; tests/workflows pins the two copies to each other.

const INLINE_TAGS = 'a|abbr|b|bdi|bdo|cite|code|data|dfn|em|i|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr'
const INLINE_TAG_RE = new RegExp('</?(?:' + INLINE_TAGS + ')\\b[^>]*>', 'gi')
const ELLIPSIS_RE = /\s*(?:\[\s*(?:\.{3}|\u2026)\s*\]|\.{3}|\u2026)\s*/
const MIN_SPAN_CHARS = 20
const MIN_PART_CHARS = 8
// Counted in compared characters (no whitespace): about two sentences. A wider gap lets two unrelated passages of a
// long page pass as one quote.
const MAX_GAP_CHARS = 300
const SAFE_ID_RE = /^[\w-]+$/
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c' }

export function fnv1a(text) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function squash(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

// Everything of a finding that verification rests on: checked on disk by check-findings.mjs, recomputed by the workflow
// from what the retriever returned, and checked again by state.mjs before the claim is persisted.
export function findingHash(finding, pageId) {
  const value = finding.value && typeof finding.value === 'object' ? finding.value.number + ' ' + squash(finding.value.unit) : ''
  return fnv1a([pageId, finding.sub_question, finding.claim, finding.quote, finding.date, value].map(squash).join('\n'))
}

// Ids become file names (pages/<id>.json, retrieval/<stem>.json), so nothing with a separator or a dot passes.
// Everything of a printed check page the workflow acts on. A model relays the page, so the workflow recomputes this
// from what arrived: a list that came back empty, short or altered no longer matches.
export function checkFingerprint({ round, page, pages, sources, findings }) {
  const links = sources.map((source) => source.key + '|' + source.link)
  const spans = findings.map((finding) => finding.key + '|' + finding.span + '|' + finding.hash + '|' + (finding.duplicate_of ?? ''))
  return fnv1a([round, page, pages, ...links.sort(), ...spans.sort()].join('\n'))
}

export function isSafeId(id) {
  return typeof id === 'string' && SAFE_ID_RE.test(id)
}

export function htmlToText(html) {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(INLINE_TAG_RE, '')
    .replace(/<[^>]+>/g, '\n')
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

export function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => codePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => codePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (entity, name) => NAMED_ENTITIES[name.toLowerCase()] ?? entity)
}

function codePoint(code) {
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
}

// A quote counts as present when each part between its ellipses occurs in the page, in order and close together.
// Whitespace, case, typographic quotes and Markdown markers are ignored: a scraper's Markdown and a raw fetch disagree
// on all of them.
export function containsSpan(pageText, quote) {
  const parts = String(quote ?? '').split(ELLIPSIS_RE).map(comparable).filter(Boolean)
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  if (total < MIN_SPAN_CHARS || parts.some((part) => part.length < MIN_PART_CHARS)) return false

  const page = comparable(pageText)
  const [first, ...rest] = parts
  return startsOf(page, first).some((at) => restFollows(page, rest, at + first.length))
}

function restFollows(page, parts, from) {
  if (parts.length === 0) return true
  const [part, ...rest] = parts
  const reach = page.slice(from, from + MAX_GAP_CHARS + part.length)
  return startsOf(reach, part).some((at) => restFollows(page, rest, from + at + part.length))
}

function startsOf(text, part) {
  const starts = []
  for (let at = text.indexOf(part); at !== -1; at = text.indexOf(part, at + 1)) starts.push(at)
  return starts
}

function comparable(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/\]\([^)\s]*\)/g, ' ')
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[*_`#>|\\[\]]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

export function normalizeUrl(url) {
  return String(url ?? '').trim().replace(/#.*$/, '').replace(/\/+$/, '').replace(/^(https?:\/\/[^/]+)/i, (origin) => origin.toLowerCase())
}

export function pageId(url) {
  return 'p' + fnv1a(normalizeUrl(url))
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function stripTags(html) {
  return squash(decodeEntities(String(html ?? '').replace(/<[^>]+>/g, ' ')))
}
