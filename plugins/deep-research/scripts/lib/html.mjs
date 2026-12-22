// The one policy for HTML a model wrote into the report: check-report.mjs reports what it removes, render.mjs ships only
// what it leaves. The output is rebuilt from an allowlist, so every "<" in it starts a tag this file wrote.
import { decodeEntities } from './text.mjs'

const CALLOUT_TONES = /^(note|warning)$/
const ALLOWED = {
  a: { href: isSafeHref },
  br: {},
  code: {},
  data: { value: (value) => !/[<>]/.test(value), 'data-claim': (value) => /^[\w-]+$/.test(value) },
  div: { class: (value) => value === 'dr-callout', 'data-tone': (value) => CALLOUT_TONES.test(value), role: (value) => value === 'note' },
  em: {},
  li: {},
  ol: {},
  p: { class: (value) => value === 'dr-callout__title' },
  span: {},
  strong: {},
  sub: {},
  sup: {},
  ul: {},
}
const MARKUP_RE = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^<>]*>|</g
const TAG_RE = /^<(\/?)([a-zA-Z][\w:-]*)([\s\S]*?)\/?>$/
const ATTRIBUTE_RE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g
const SAFE_LINK_RE = /^(https?:\/\/|#[\w-]*$)/i

export const ALLOWED_TAGS = Object.keys(ALLOWED)

// Returns the safe HTML and what was taken out, as "<tag>" or "<tag attribute>" entries, each once.
export function sanitizeProse(html) {
  const removed = new Set()
  const safe = String(html ?? '').replace(MARKUP_RE, (markup) => {
    if (markup === '<') return '&lt;'
    if (markup.startsWith('<!--')) return ''
    return rebuildTag(markup, removed)
  })
  return { html: safe, removed: [...removed] }
}

export function isSafeUrl(url) {
  return /^https?:\/\//i.test(comparableUrl(url))
}

function rebuildTag(markup, removed) {
  const [, closing, rawName, rest] = TAG_RE.exec(markup) ?? []
  const name = String(rawName ?? '').toLowerCase()
  const allowed = Object.hasOwn(ALLOWED, name) ? ALLOWED[name] : null
  if (!allowed) {
    removed.add('<' + (name || '?') + '>')
    return ''
  }
  if (closing) return '</' + name + '>'

  const given = new Map()
  for (const [, rawAttribute, double, single, bare] of rest.matchAll(ATTRIBUTE_RE)) {
    const attribute = rawAttribute.toLowerCase()
    const quoted = double ?? single
    const accepts = Object.hasOwn(allowed, attribute) ? allowed[attribute] : null
    // An unquoted value is where the tag-splitting tricks live, so only quoted ones are read.
    if (!accepts || quoted === undefined || bare !== undefined || given.has(attribute) || !accepts(decodeEntities(quoted))) removed.add('<' + name + ' ' + attribute + '>')
    else given.set(attribute, decodeEntities(quoted))
  }
  // Allowlist order, so <data value data-claim> always comes out in the one form the claim checks read.
  const kept = Object.keys(allowed).filter((attribute) => given.has(attribute)).map((attribute) => ' ' + attribute + '="' + escapeAttribute(given.get(attribute)) + '"')
  return '<' + name + kept.join('') + '>'
}

function isSafeHref(value) {
  return SAFE_LINK_RE.test(comparableUrl(value))
}

// Browsers drop tabs, newlines and other control characters inside a scheme, so "java\tscript:" is compared without them.
function comparableUrl(url) {
  return decodeEntities(String(url ?? '')).replace(/[\u0000-\u0020\u007f-\u009f]/g, '')
}

// Brackets are encoded so a "[3]" inside a link target is never taken for a citation.
function escapeAttribute(value) {
  return value.replace(/[&<>"'\[\]]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '[': '%5B', ']': '%5D' })[char])
}
