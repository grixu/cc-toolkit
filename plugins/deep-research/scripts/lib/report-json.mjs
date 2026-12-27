// The report is JSON a model typed by hand, so it can break the way hand-typed JSON does: a quotation mark or a line
// break left bare inside a string. This finds every such place for a repair, and can re-escape them in code.

const EXCERPT_RADIUS = 80
const CONTROL_ESCAPES = { '\n': '\\n', '\r': '\\r', '\t': '\\t' }
const KEY_END_RE = /\s*:/y
const NEXT_KEY_RE = /,\s*"(?:[^"\\]|\\.)*"\s*:/y
const NEXT_VALUE_RE = /,\s*(?:["{[\-\d]|true|false|null)/y
const BARE_QUOTE = 'A quotation mark inside a string is not escaped.'
const BARE_CONTROL = 'A line break or a tab inside a string is not escaped.'

// Returns { report }, or { defects: [{ message, line, column, excerpt }] } with every place that keeps the text from parsing.
export function parseReport(text) {
  try {
    return { report: JSON.parse(text) }
  } catch (error) {
    const recovered = recoverReport(text)
    const defects = recovered ? recovered.defects : [{ message: error.message, ...locate(text, parserPosition(error, text)) }]
    return { defects }
  }
}

// Returns { text, report, defects } with every bare quotation mark and control character escaped, or null when the
// result still does not parse. A mark followed by what reads as the next key or value is taken as the end of its string.
export function recoverReport(text) {
  const { escaped, places } = escapeBareCharacters(text)
  if (!places.length) return null

  try {
    const report = JSON.parse(escaped)
    return { text: escaped, report, defects: places.map(({ position, message }) => ({ message, ...locate(text, position) })) }
  } catch {
    return null
  }
}

function escapeBareCharacters(text) {
  const places = []
  const containers = []
  let escaped = ''
  let keyComesNext = false
  let i = 0

  while (i < text.length) {
    const char = text[i]
    if (char !== '"') {
      if (char === '{' || char === '[') containers.push(char)
      if (char === '}' || char === ']') containers.pop()
      if ('{[}],:'.includes(char)) keyComesNext = char === '{' || (char === ',' && containers.at(-1) === '{')
      escaped += char
      i++
      continue
    }

    const isKey = keyComesNext
    escaped += '"'
    i++
    while (i < text.length) {
      const inner = text[i]
      if (inner === '\\') {
        escaped += text.slice(i, i + 2)
        i += 2
        continue
      }
      if (inner === '"') {
        if (endsString(text, i, isKey, containers.at(-1))) break
        places.push({ position: i, message: BARE_QUOTE })
        escaped += '\\"'
      } else if (CONTROL_ESCAPES[inner]) {
        places.push({ position: i, message: BARE_CONTROL })
        escaped += CONTROL_ESCAPES[inner]
      } else {
        escaped += inner
      }
      i++
    }
    escaped += '"'
    i++
    keyComesNext = false
  }
  return { escaped, places }
}

function endsString(text, quoteAt, isKey, container) {
  if (isKey) return matchesAt(KEY_END_RE, text, quoteAt + 1)

  let next = quoteAt + 1
  while (next < text.length && /\s/.test(text[next])) next++
  if (next >= text.length) return true
  if (text[next] === '}') return container === '{'
  if (text[next] === ']') return container === '['
  if (text[next] !== ',') return false
  return matchesAt(container === '{' ? NEXT_KEY_RE : NEXT_VALUE_RE, text, next)
}

function matchesAt(stickyPattern, text, index) {
  stickyPattern.lastIndex = index
  return stickyPattern.test(text)
}

// "Unexpected end of JSON input" carries no position: the place is the end of the text.
function parserPosition(error, text) {
  const stated = /position (\d+)/.exec(error.message)
  return stated ? Number(stated[1]) : text.length
}

function locate(text, position) {
  const before = text.slice(0, position)
  const line = before.split('\n').length
  const column = position - before.lastIndexOf('\n')
  const excerpt = text.slice(Math.max(0, position - EXCERPT_RADIUS), position + EXCERPT_RADIUS)
  return { line, column, excerpt }
}
