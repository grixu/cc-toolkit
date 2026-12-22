export const VIEW_WIDTH = 640

export const FONT = { label: 13, small: 11.5, node: 13 }

const AVERAGE_EM = 0.56
const WIDE_EM = 0.7
const NARROW_EM = 0.32
const CJK_EM = 1
const WIDE_CHARS = /[A-Z0-9MWmw%$@#&]/
const NARROW_CHARS = /[ilj1tfI.,:;|!'()\-]/
const CJK_CHARS = /[\u2E80-\uFFFF]/

export class FigureError extends Error {
  constructor(code, message, { path = '', hint = '' } = {}) {
    super(message)
    this.name = 'FigureError'
    this.code = code
    this.path = path
    this.hint = hint
  }

  toEntry() {
    return { code: this.code, path: this.path, message: this.message, hint: this.hint }
  }
}

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g

export const escapeXml = (value) => String(value)
  .replace(CONTROL_CHARS, '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

export const round = (value) => Math.round(value * 100) / 100

export function el(name, attrs = {}, children = '') {
  const rendered = Object.entries(attrs)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([key, value]) => ` ${key}="${escapeXml(typeof value === 'number' ? round(value) : value)}"`)
    .join('')
  return children === null ? `<${name}${rendered}/>` : `<${name}${rendered}>${children}</${name}>`
}

const ELLIPSIS = '\u2026'

export const classes = (...names) => names.filter(Boolean).join(' ')

export function textWidth(text, fontSize) {
  let ems = 0
  for (const char of String(text)) {
    if (CJK_CHARS.test(char)) ems += CJK_EM
    else if (NARROW_CHARS.test(char)) ems += NARROW_EM
    else if (WIDE_CHARS.test(char)) ems += WIDE_EM
    else ems += AVERAGE_EM
  }
  return ems * fontSize
}

export function ensureFits(text, fontSize, maxWidth, { path, what = 'label' }) {
  const width = textWidth(text, fontSize)
  if (width <= maxWidth) return
  const allowed = Math.max(1, Math.floor(String(text).length * maxWidth / width))
  throw new FigureError('text/overflow', `${what} "${text}" is wider than the ${Math.floor(maxWidth)}px available`, {
    path,
    hint: `shorten the ${what} to about ${allowed} characters; the generator never truncates text`,
  })
}

// Cuts on a code point and ends in an ellipsis; a caller that draws the result keeps the whole text in a <title>.
export function truncateToFit(text, fontSize, maxWidth) {
  if (textWidth(text, fontSize) <= maxWidth) return String(text)
  const kept = Array.from(String(text))
  while (kept.length > 1 && textWidth(kept.join('').trimEnd() + ELLIPSIS, fontSize) > maxWidth) kept.pop()
  return kept.join('').trimEnd() + ELLIPSIS
}

export function wrapWords(text, fontSize, maxWidth, { path, maxLines, what = 'label' }) {
  const lines = []
  let current = ''
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    ensureFits(word, fontSize, maxWidth, { path, what: `word in ${what}` })
    const candidate = current ? `${current} ${word}` : word
    if (!current || textWidth(candidate, fontSize) <= maxWidth) current = candidate
    else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  if (lines.length > maxLines) {
    throw new FigureError('text/overflow', `${what} "${text}" needs ${lines.length} lines; the limit is ${maxLines}`, {
      path,
      hint: `shorten the ${what} so it wraps to ${maxLines} lines or fewer`,
    })
  }
  return lines
}

export function decimalsOf(value) {
  const text = String(value)
  if (/e/i.test(text)) return 6
  const [, fraction = ''] = text.split('.')
  return Math.min(fraction.length, 6)
}

export const formatNumber = (value, decimals) => value.toFixed(decimals)

export function niceScale(maxValue, targetTicks = 4) {
  if (!(maxValue > 0)) return { step: 1, max: 1, ticks: [0, 1], decimals: 0 }
  const rawStep = maxValue / targetTicks
  const magnitude = 10 ** Math.floor(Math.log10(rawStep))
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rawStep)
  const count = Math.ceil(maxValue / step - 1e-9)
  const ticks = Array.from({ length: count + 1 }, (_, index) => Math.round(index * step * 1e9) / 1e9)
  return { step, max: ticks[count], ticks, decimals: Math.max(decimalsOf(step), 0) }
}

export function figureRoot({ prefix, kind, title, description, height, body, extraDefs = '' }) {
  const attrs = {
    xmlns: 'http://www.w3.org/2000/svg',
    id: prefix,
    class: `dr-chart dr-chart--${kind}`,
    viewBox: `0 0 ${VIEW_WIDTH} ${round(height)}`,
    role: 'img',
    'aria-labelledby': `${prefix}-title ${prefix}-desc`,
  }
  const head = el('title', { id: `${prefix}-title` }, escapeXml(title)) + el('desc', { id: `${prefix}-desc` }, escapeXml(description))
  return el('svg', attrs, head + extraDefs + body)
}

export const unique = (values) => [...new Set(values)]
