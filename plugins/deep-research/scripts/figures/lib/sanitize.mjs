import { FigureError, escapeXml } from './core.mjs'

const MAX_INPUT_BYTES = 1024 * 1024
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

const ELEMENTS = new Set(['svg', 'g', 'defs', 'title', 'desc', 'text', 'tspan', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'marker', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'symbol', 'use', 'style'])
const TEXT_ELEMENTS = new Set(['text', 'tspan', 'title', 'desc', 'style'])
const ATTRIBUTES = new Set([
  'id', 'class', 'viewBox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'd', 'points', 'transform',
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit',
  'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'clip-rule', 'visibility', 'display',
  'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'text-anchor', 'dominant-baseline', 'alignment-baseline', 'text-decoration', 'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust',
  'marker-start', 'marker-mid', 'marker-end', 'clip-path', 'markerWidth', 'markerHeight', 'markerUnits', 'refX', 'refY', 'orient',
  'gradientUnits', 'gradientTransform', 'spreadMethod', 'offset', 'stop-color', 'stop-opacity', 'clipPathUnits', 'preserveAspectRatio', 'role', 'xml:space',
])
const REFERENCE_ATTRIBUTES = new Set(['href', 'xlink:href'])
const ID_LIST_ATTRIBUTES = new Set(['aria-labelledby', 'aria-describedby'])
const ID_VALUE = /^[A-Za-z_][\w.:-]*$/
const FRAGMENT = /^#([A-Za-z_][\w.:-]*)$/
const UNSAFE_VALUE = /javascript:|vbscript:|data:|expression\(|@import|behavior:|-moz-binding|url\((?!['"]?#)/
const SCOPE_BLOCKED = /(^|[^\w-])(:root|:host|html|body)(?![\w-])/i
const SELECTOR_CHARS = /^[\w\s.#:\-[\]="'~|^$*>+(),%]+$/
const MEDIA_CONDITION = /^[\w\s:().,/-]+$/

export function sanitize(svg, { idPrefix = 'fig', accessible } = {}) {
  if (typeof svg !== 'string') throw new FigureError('svg/not-svg', 'the skill returned something other than text', { hint: 'return one SVG document as a string' })
  if (svg.length > MAX_INPUT_BYTES) throw new FigureError('svg/too-large', 'the SVG is larger than 1 MB', { hint: 'drop embedded assets such as fonts and images' })

  const root = parseSingleRoot(svg)
  const cleaned = cleanElement(root, { prefix: idPrefix, isRoot: true })
  if (accessible) addAccessibleNames(cleaned, accessible, idPrefix)
  return serialize(cleaned)
}

function parseSingleRoot(source) {
  const tree = parseXml(source)
  const elements = tree.children.filter((child) => child.name)
  const stray = tree.children.some((child) => child.text !== undefined && child.text.trim() !== '')
  if (stray || elements.length !== 1 || elements[0].name !== 'svg') {
    throw new FigureError('svg/not-single-root', 'the output is not exactly one <svg> document', { hint: 'return a single <svg> element with no HTML page around it' })
  }
  return elements[0]
}

function parseXml(source) {
  const root = { children: [] }
  const stack = [root]
  let position = 0
  while (position < source.length) {
    const open = source.indexOf('<', position)
    if (open < 0) {
      stack.at(-1).children.push({ text: decodeEntities(source.slice(position)) })
      break
    }
    if (open > position) stack.at(-1).children.push({ text: decodeEntities(source.slice(position, open)) })
    position = readMarkup(source, open, stack)
  }
  if (stack.length !== 1) throw malformed('an element is never closed')
  return root
}

function readMarkup(source, open, stack) {
  if (source.startsWith('<!--', open)) return skipPast(source, '-->', open + 4)
  if (source.startsWith('<?', open)) return skipPast(source, '?>', open + 2)
  if (source.startsWith('<![CDATA[', open)) {
    const end = source.indexOf(']]>', open)
    if (end < 0) throw malformed('unterminated CDATA')
    stack.at(-1).children.push({ text: source.slice(open + 9, end) })
    return end + 3
  }
  if (source.startsWith('<!', open)) throw new FigureError('svg/doctype', 'a DOCTYPE or entity declaration is not allowed', { hint: 'remove the <!DOCTYPE> block' })
  if (source.startsWith('</', open)) return readClosingTag(source, open, stack)
  return readOpeningTag(source, open, stack)
}

function readClosingTag(source, open, stack) {
  const match = /^<\/([^\s>]+)\s*>/.exec(source.slice(open, open + 300))
  if (!match || stack.length === 1 || stack.at(-1).name !== match[1]) throw malformed('mismatched closing tag')
  stack.pop()
  return open + match[0].length
}

function readOpeningTag(source, open, stack) {
  const name = /^<([A-Za-z_][\w:.-]*)/.exec(source.slice(open, open + 100))
  if (!name) throw malformed('a "<" that does not start a tag')
  const node = { name: name[1], attrs: [], children: [] }
  let position = open + name[0].length
  const attribute = /\s+([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y
  const closing = /\s*(\/?)>/y
  for (;;) {
    attribute.lastIndex = position
    const found = attribute.exec(source)
    if (!found) break
    node.attrs.push([found[1], decodeEntities(found[2] ?? found[3])])
    position = attribute.lastIndex
  }
  closing.lastIndex = position
  const end = closing.exec(source)
  if (!end) throw malformed('a tag with an unquoted or unterminated attribute')
  stack.at(-1).children.push(node)
  if (!end[1]) stack.push(node)
  return closing.lastIndex
}

function skipPast(source, terminator, from) {
  const end = source.indexOf(terminator, from)
  if (end < 0) throw malformed('unterminated comment or processing instruction')
  return end + terminator.length
}

const malformed = (detail) => new FigureError('svg/malformed', 'the SVG is not well-formed XML: ' + detail, { hint: 'return valid, closed markup' })

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] !== '#') return NAMED_ENTITIES[body] ?? whole
    const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
}

function cleanElement(node, context) {
  const attrs = node.attrs.map(([name, value]) => cleanAttribute(name, value, context)).filter(Boolean)
  const children = node.name === 'style' ? [] : node.children.map((child) => cleanChild(node, child, context)).filter(Boolean)
  const cleaned = { name: node.name, attrs, children }
  if (node.name === 'style') {
    const css = scopeCss(node.children.map((child) => child.text ?? '').join(''), context.prefix)
    if (!css) return null
    cleaned.children = [{ text: css, raw: true }]
  }
  if (context.isRoot) finishRoot(cleaned, context.prefix)
  return cleaned
}

function cleanChild(parent, child, context) {
  if (child.text !== undefined) return TEXT_ELEMENTS.has(parent.name) || child.text.trim() === '' ? child : null
  if (!ELEMENTS.has(child.name)) return null
  return cleanElement(child, { ...context, isRoot: false })
}

function cleanAttribute(name, value, context) {
  if (/^on/i.test(name)) return null
  if (REFERENCE_ATTRIBUTES.has(name)) return cleanReference(name, value, context)
  if (name === 'style') return isUnsafe(value) ? null : [name, rewriteUrls(value, context.prefix)]
  if (ID_LIST_ATTRIBUTES.has(name)) return [name, value.split(/\s+/).filter(Boolean).filter((id) => ID_VALUE.test(id)).map((id) => context.prefix + '-' + id).join(' ')]
  if (!ATTRIBUTES.has(name) && !/^aria-[a-z]+$/.test(name)) return null
  if (name === 'id') return ID_VALUE.test(value) ? [name, context.prefix + '-' + value] : null
  if (isUnsafe(value)) return null
  return [name, rewriteUrls(value, context.prefix)]
}

function cleanReference(name, value, context) {
  const fragment = FRAGMENT.exec(value.trim())
  return fragment ? [name, '#' + context.prefix + '-' + fragment[1]] : null
}

function isUnsafe(value) {
  const normalised = value.toLowerCase().replace(/[\s\u0000-\u001f]/g, '')
  return value.includes('\\') || UNSAFE_VALUE.test(normalised)
}

const rewriteUrls = (value, prefix) => value.replace(/url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g, (whole, quote, id) => 'url(#' + prefix + '-' + id + ')')

function finishRoot(root, prefix) {
  const kept = root.attrs.filter(([name]) => name !== 'id' && name !== 'xmlns')
  root.attrs = [['xmlns', SVG_NAMESPACE], ['id', prefix], ...kept]
}

function addAccessibleNames(root, { title, description }, prefix) {
  const named = (name, text) => {
    const existing = root.children.find((child) => child.name === name)
    if (existing) {
      if (!existing.attrs.some(([attr]) => attr === 'id')) existing.attrs.push(['id', prefix + '--' + name])
      return existing.attrs.find(([attr]) => attr === 'id')[1]
    }
    const id = prefix + '--' + name
    root.children.unshift({ name, attrs: [['id', id]], children: [{ text }] })
    return id
  }
  const descId = named('desc', description)
  const titleId = named('title', title)
  root.attrs = root.attrs.filter(([name]) => name !== 'role' && name !== 'aria-labelledby')
  root.attrs.push(['role', 'img'], ['aria-labelledby', titleId + ' ' + descId])
}

function serialize(node) {
  if (node.text !== undefined) return node.raw ? node.text : escapeXml(node.text)
  const attrs = node.attrs.map(([name, value]) => ' ' + name + '="' + escapeXml(value) + '"').join('')
  if (node.children.length === 0) return '<' + node.name + attrs + '/>'
  return '<' + node.name + attrs + '>' + node.children.map(serialize).join('') + '</' + node.name + '>'
}

function scopeCss(source, prefix) {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '')
  if (/[<\\]/.test(css)) throw cssError('contains "<" or a backslash')
  return scopeRules(css, prefix)
}

function scopeRules(css, prefix) {
  const output = []
  let position = 0
  while (position < css.length) {
    const open = css.indexOf('{', position)
    const semicolon = css.indexOf(';', position)
    if (css.slice(position).trim() === '') break
    if (open < 0 || (semicolon >= 0 && semicolon < open)) throw cssError('has a statement at-rule such as @import')
    const prelude = css.slice(position, open).trim()
    const close = matchingBrace(css, open)
    const body = css.slice(open + 1, close)
    position = close + 1
    const rule = scopeRule(prelude, body, prefix)
    if (rule) output.push(rule)
  }
  return output.join('')
}

function scopeRule(prelude, body, prefix) {
  if (prelude.startsWith('@')) return scopeAtRule(prelude, body, prefix)
  if (isUnsafe(body) || body.includes('{')) return ''
  const selectors = splitSelectors(prelude).map((selector) => scopeSelector(selector, prefix))
  return selectors.join(',') + '{' + rewriteUrls(body.trim(), prefix) + '}'
}

function scopeAtRule(prelude, body, prefix) {
  const name = /^@([\w-]+)/.exec(prelude)?.[1]
  if (name === 'font-face') return ''
  const condition = prelude.slice(6).trim()
  if (name !== 'media' || !MEDIA_CONDITION.test(condition)) throw cssError('uses the at-rule ' + prelude.split(/\s/)[0] + ', which cannot be scoped')
  const inner = scopeRules(body, prefix)
  return inner ? '@media ' + condition + '{' + inner + '}' : ''
}

function scopeSelector(selector, prefix) {
  if (!SELECTOR_CHARS.test(selector) || SCOPE_BLOCKED.test(selector)) throw cssError('has the selector "' + selector + '", which cannot be scoped to one figure')
  const withIds = selector.replace(/#([A-Za-z_][\w-]*)/g, (whole, id) => '#' + prefix + '-' + id)
  const root = '#' + prefix
  return /^svg(?![\w-])/.test(withIds) ? root + withIds.slice(3) : root + ' ' + withIds
}

function splitSelectors(prelude) {
  const parts = []
  let depth = 0
  let current = ''
  for (const char of prelude) {
    if (char === '(' || char === '[') depth += 1
    if (char === ')' || char === ']') depth -= 1
    if (char === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else current += char
  }
  parts.push(current.trim())
  return parts.filter(Boolean)
}

function matchingBrace(css, open) {
  let depth = 0
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1
    if (css[index] === '}') depth -= 1
    if (depth === 0) return index
  }
  throw cssError('has an unclosed block')
}

const cssError = (detail) => new FigureError('svg/css-unscopable', 'the <style> element ' + detail, { hint: 'use plain class or element selectors and @media only; the embed step prefixes every selector with the figure id' })
