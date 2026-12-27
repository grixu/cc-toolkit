#!/usr/bin/env node
// Maps a repo's DESIGN.md and the token files it names onto the report's --dr-* tokens.
//   node extract-tokens.mjs [--repo <dir>] [--design <DESIGN.md>] [--out <override.css>] [--json | --css]
// The override is self-contained: every value is a literal with its var() chain resolved, so it works
// inline in the report next to tokens.css and report.css, which never see the repo's own stylesheet.
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_TOKENS = fileURLToPath(new URL('../../assets/report/tokens.css', import.meta.url))
const DESIGN_LOCATIONS = ['DESIGN.md', 'docs/DESIGN.md', 'design/DESIGN.md']
const MAX_SOURCE_BYTES = 1_000_000
const NEVER_TEXT = /never (used as )?text|not (for )?text|graphics only|decorative only/i

// [report token, value kind, repo token names in order of preference, may carry text].
// "@x" reuses the value mapped to --dr-x. A kind check runs first because names collide across kinds:
// a repo's --text-body is a size, the report's --dr-text-body is a colour.
const ROLES = [
  ['canvas', 'color', ['canvas', 'background', 'bg', 'page', 'bg-page', 'surface-page', 'background-page']],
  ['surface', 'color', ['panel', 'surface', 'card', 'surface-raised', 'bg-surface', 'bg-card']],
  ['surface-sunken', 'color', ['tray', 'surface-sunken', 'surface-muted', 'bg-muted', 'inset', 'well']],
  ['border', 'color', ['border', 'outline', 'divider', 'hairline', 'border-subtle', 'line']],
  ['border-strong', 'color', ['border-strong', 'diagram-line', 'outline-strong', 'line-strong']],
  ['text-heading', 'color', ['heading', 'text-heading', 'headings', 'foreground-heading'], true],
  ['text-body', 'color', ['text', 'body', 'foreground', 'fg', 'text-primary', 'text-default', 'text-body'], true],
  ['text-muted', 'color', ['muted', 'text-muted', 'text-secondary', 'muted-foreground', 'fg-muted', 'caption'], true],
  ['accent', 'color', ['primary', 'accent', 'brand', 'link'], true],
  ['accent-strong', 'color', ['primary-strong', 'primary-text', 'accent-strong', 'primary-dark', '@accent'], true],
  ['accent-tint', 'color', ['primary-tint', 'primary-subtle', 'primary-bg', 'accent-tint', 'accent-bg', 'accent-subtle', 'success-bg', 'info-bg']],
  ['accent-line', 'color', ['primary-line', 'primary-border', 'accent-line', 'selection']],
  ['on-accent', 'color', ['on-primary', 'primary-foreground', 'on-accent', 'accent-foreground', 'primary-contrast'], true],
  ['focus', 'color', ['focus', 'focus-ring', 'ring']],
  ['selection', 'color', ['selection']],
  ['warning', 'color', ['warning', 'warn', 'caution'], true],
  ['warning-tint', 'color', ['warning-bg', 'warning-tint', 'warning-subtle']],
  ['warning-line', 'color', ['warning-border', 'warning-line', '@warning']],
  ['positive', 'color', ['success', 'positive'], true],
  ['positive-tint', 'color', ['success-bg', 'positive-bg', 'positive-tint', 'success-tint']],
  ['tier-community', 'color', ['tier-community', 'warning', 'tertiary', 'secondary'], true],
  ['tier-community-tint', 'color', ['warning-bg', 'warning-tint', 'secondary-tint', 'secondary-bg']],
  ['font-heading', 'font', ['font-display', 'font-heading', 'font-title']],
  ['font-reading', 'font', ['font-text', 'font-body', 'font-reading', 'font-sans', 'font-serif']],
  ['font-ui', 'font', ['font-ui', 'font-text', 'font-body', 'font-sans']],
  ['font-mono', 'font', ['font-code', 'font-mono']],
  ['radius-md', 'length', ['radius-md', 'radius-panel', 'radius-card', 'radius', 'radius-lg']],
  ['radius-sm', 'length', ['radius-sm', 'radius-inset', 'radius-control', 'radius-xs']],
]

// Without a mapped repo tint or line, the report's own teal tints would sit next to the repo's accent.
const DERIVED_FROM_ACCENT = {
  'accent-tint': 'color-mix(in oklch, var(--dr-accent) 10%, var(--dr-canvas))',
  'accent-line': 'color-mix(in oklch, var(--dr-accent) 40%, var(--dr-canvas))',
}

export function extractTokens(repoDir, { designPath = null, defaultsPath = DEFAULT_TOKENS } = {}) {
  const repo = resolve(repoDir)
  const result = emptyResult()
  const design = findDesign(repo, designPath)
  if (!design) {
    result.notes.push(designPath ? 'DESIGN.md not found at ' + designPath + ': report defaults.' : 'No DESIGN.md in the repo root or docs/: report defaults.')
    return result
  }

  result.design = relative(repo, design)
  const designText = readText(design) ?? ''
  const sources = collectSources(repo, design, designText, result)
  const store = declarationStore(sources.map((source) => source.css), result)
  const neverText = neverTextNames([...sources.map((source) => source.css), designText])
  if (store.size === 0) {
    result.notes.push('No custom properties found in the design sources: report defaults.')
    return result
  }

  result.theme = store.hasDark ? 'light-dark' : 'light-only'
  const defaults = defaultDarkHalves(defaultsPath)
  for (const role of ROLES) mapRole(role, { store, neverText, defaults, result })
  deriveAccentTints(result)
  result.css = composeCss(result)
  return result
}

export function formatReport(result) {
  const lines = []
  lines.push(result.design ? 'Design source: ' + result.design : 'Design source: none')
  for (const file of result.tokenFiles) lines.push('Token file: ' + file)
  if (result.theme) lines.push('Theme: ' + result.theme + (result.theme === 'light-only' ? ' (the report keeps its own dark values)' : ''))
  for (const mapped of result.mapped) lines.push('mapped   --dr-' + mapped.token + ' <- --' + mapped.from)
  for (const derived of result.derived) lines.push('derived  --dr-' + derived.token + ' from the accent')
  for (const fallback of result.fallbacks) lines.push('default  --dr-' + fallback.token + ' (' + fallback.reason + ')')
  for (const note of result.notes) lines.push(note)
  for (const warning of result.warnings) lines.push('warning: ' + warning)
  return lines.join('\n')
}

function emptyResult() {
  return { design: null, tokenFiles: [], theme: null, overrides: {}, mapped: [], derived: [], fallbacks: [], notes: [], warnings: [], css: '' }
}

function findDesign(repo, designPath) {
  const candidates = designPath ? [isAbsolute(designPath) ? designPath : join(repo, designPath)] : DESIGN_LOCATIONS.map((location) => join(repo, location))
  return candidates.find((candidate) => isReadableFile(candidate)) ?? null
}

function isReadableFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function readText(path) {
  try {
    if (statSync(path).size > MAX_SOURCE_BYTES) return null
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

function collectSources(repo, design, designText, result) {
  const sources = []
  for (const path of namedCssFiles(repo, design, designText)) {
    const css = readText(path)
    if (css === null) {
      result.warnings.push(relative(repo, path) + ' is unreadable or larger than 1 MB: skipped.')
      continue
    }
    if (/<\/style/i.test(css)) {
      result.warnings.push(relative(repo, path) + ' contains "</style": skipped.')
      continue
    }
    result.tokenFiles.push(relative(repo, path))
    sources.push({ css })
  }
  for (const block of fencedCssBlocks(designText)) sources.push({ css: block })
  if (sources.length === 0) result.notes.push('DESIGN.md names no token file and has no css block.')
  return sources
}

function namedCssFiles(repo, design, designText) {
  const found = new Set()
  for (const match of designText.matchAll(/([\w@~./-]+\.css)\b/g)) {
    const mention = match[1]
    if (/^(https?:|\/\/)/.test(mention) || mention.includes('node_modules')) continue
    const file = [join(repo, mention), join(dirname(design), mention)].find((candidate) => isReadableFile(candidate) && isInside(repo, candidate))
    if (file) found.add(file)
  }
  return [...found]
}

function isInside(repo, path) {
  try {
    const inside = relative(realpathSync(repo), realpathSync(path))
    return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside) && !inside.startsWith(sep)
  } catch {
    return false
  }
}

function fencedCssBlocks(markdown) {
  return [...markdown.matchAll(/^[\t ]*```css[^\n]*\n([\s\S]*?)^[\t ]*```/gm)].map((match) => match[1])
}

// Names a source marks as never text: a CSS comment covers the declarations up to the next blank line, and
// a DESIGN.md sentence covers the tokens it names in backticks.
function neverTextNames(texts) {
  const names = new Set()
  for (const text of texts) {
    const lines = text.split('\n')
    let marked = false
    for (const line of lines) {
      if (line.trim() === '') marked = false
      if (NEVER_TEXT.test(line)) {
        marked = line.includes('/*') || line.includes('*/')
        for (const sentence of line.split(/(?<=[.!?])\s+/)) {
          if (NEVER_TEXT.test(sentence)) for (const name of backtickedNames(sentence)) names.add(name)
        }
      }
      if (marked) for (const name of declaredNames(line)) names.add(name)
    }
  }
  return names
}

function backtickedNames(line) {
  return [...line.matchAll(/`--([\w-]+)`/g)].map((match) => normalizeName(match[1]))
}

function declaredNames(line) {
  return [...line.matchAll(/--([\w-]+)\s*:/g)].map((match) => normalizeName(match[1]))
}

function normalizeName(name) {
  return name.replace(/^(color|colors|clr)-/, '')
}

// ---- CSS scanning ----

function declarationStore(cssTexts, result) {
  const base = new Map()
  const dark = new Map()
  for (const css of cssTexts) {
    for (const { name, value, context } of scanDeclarations(css)) {
      if (!isSafeValue(value)) {
        result.warnings.push('--' + name + ' has a value the report cannot inline: skipped.')
        continue
      }
      ;(context === 'dark' ? dark : base).set(name, value)
    }
  }
  const hasDark = dark.size > 0 || [...base.values()].some((value) => value.includes('light-dark('))
  return { base, dark, hasDark, size: base.size + dark.size }
}

function isSafeValue(value) {
  return value !== '' && hasBalancedParens(value) && !/url\(|<|@import|expression\(|[;{}]/i.test(value)
}

function hasBalancedParens(value) {
  let depth = 0
  for (const char of value) {
    depth += char === '(' ? 1 : char === ')' ? -1 : 0
    if (depth < 0) return false
  }
  return depth === 0
}

const ROOT_SELECTOR = /^(:root|html|body|\*)(:not\(\[data-theme=["']?light["']?\]\))?$/
const DARK_SELECTOR = /^(:root|html|body)?(\[data-theme=["']?dark["']?\]|\.dark)$/

// Tolerant scanner: a stray brace, an unterminated comment or an unbalanced paren loses only the
// declaration it sits in. Only :root-level rules, optionally inside a dark media query, are read.
function scanDeclarations(css) {
  const text = css.replace(/\/\*[\s\S]*?(\*\/|$)/g, ' ')
  const found = []
  const contexts = ['base']
  let statement = ''
  let parens = 0
  let quote = null

  const flush = () => {
    const declaration = /^\s*--([\w-]+)\s*:([\s\S]*)$/.exec(statement)
    const context = contexts[contexts.length - 1]
    if (declaration && context !== 'skip') {
      found.push({ name: normalizeName(declaration[1]), value: declaration[2].replace(/!important\s*$/i, '').replace(/\s+/g, ' ').trim(), context })
    }
    statement = ''
    parens = 0
    quote = null
  }

  for (const char of text) {
    if (quote) {
      statement += char
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      statement += char
      continue
    }
    if (char === '(') parens += 1
    if (char === ')') parens = Math.max(0, parens - 1)
    if (parens > 0 && char !== '}') {
      statement += char
      continue
    }
    if (char === ';') flush()
    else if (char === '{') {
      contexts.push(blockContext(statement.trim(), contexts[contexts.length - 1]))
      statement = ''
      parens = 0
    } else if (char === '}') {
      flush()
      if (contexts.length > 1) contexts.pop()
    } else statement += char
  }
  flush()
  return found
}

function blockContext(prelude, parent) {
  if (parent === 'skip') return 'skip'
  if (prelude.startsWith('@media')) return /prefers-color-scheme:\s*dark/.test(prelude) ? 'dark' : 'skip'
  if (prelude.startsWith('@')) return 'skip'
  const selectors = prelude.split(',').map((selector) => selector.trim())
  if (selectors.every((selector) => ROOT_SELECTOR.test(selector))) return parent
  if (parent === 'base' && selectors.every((selector) => DARK_SELECTOR.test(selector))) return 'dark'
  return 'skip'
}

// ---- Mapping ----

function mapRole([token, kind, names, carriesText = false], { store, neverText, defaults, result }) {
  for (const name of names) {
    if (carriesText && neverText.has(name)) continue
    const value = name.startsWith('@') ? result.overrides['--dr-' + name.slice(1)] : valueOf(name, store, defaults.get(token))
    if (value === undefined || classify(value) !== kind) continue
    result.overrides['--dr-' + token] = value
    result.mapped.push({ token, from: name.startsWith('@') ? 'dr-' + name.slice(1) : name })
    return
  }
  result.fallbacks.push({ token, reason: 'no matching ' + kind + ' token in the design' })
}

function valueOf(name, store, defaultDark) {
  if (!store.base.has(name) && !store.dark.has(name)) return undefined
  const light = substitute(store.base.get(name), (ref) => store.base.get(ref))
  const dark = substitute(store.dark.get(name) ?? store.base.get(name), (ref) => store.dark.get(ref) ?? store.base.get(ref))
  if (light === null || dark === null) return undefined
  if (light.includes('light-dark(')) return light
  if (light !== dark) return 'light-dark(' + light + ', ' + dark + ')'
  const keepsReportDark = !store.hasDark && defaultDark && classify(light) === 'color'
  return keepsReportDark ? 'light-dark(' + light + ', ' + defaultDark + ')' : light
}

function substitute(value, lookup, trail = new Set()) {
  if (value === undefined) return null
  let output = value
  for (let start = output.indexOf('var('); start !== -1; start = output.indexOf('var(')) {
    const end = matchingParen(output, start + 3)
    if (end === -1) return null
    const [reference, ...fallback] = splitTopLevel(output.slice(start + 4, end))
    const name = normalizeName(reference.trim().replace(/^--/, ''))
    const replacement = trail.has(name) ? null : substitute(lookup(name), lookup, new Set([...trail, name]))
    const resolved = replacement ?? (fallback.length ? substitute(fallback.join(',').trim(), lookup, trail) : null)
    if (resolved === null) return null
    output = output.slice(0, start) + resolved + output.slice(end + 1)
  }
  return output.trim()
}

function matchingParen(text, open) {
  let depth = 0
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1
    if (text[index] === ')' && --depth === 0) return index
  }
  return -1
}

function splitTopLevel(text) {
  const parts = []
  let depth = 0
  let quote = null
  let current = ''
  for (const char of text) {
    if (quote) quote = char === quote ? null : quote
    else if (char === '"' || char === "'") quote = char
    else if (char === '(') depth += 1
    else if (char === ')') depth -= 1
    if (char === ',' && depth === 0 && !quote) {
      parts.push(current)
      current = ''
    } else current += char
  }
  parts.push(current)
  return parts
}

function classify(value) {
  const first = value.startsWith('light-dark(') ? splitTopLevel(value.slice(11, -1))[0].trim() : value
  if (/^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix)\(|transparent$|currentcolor$)/i.test(first)) return 'color'
  if (/^(-?[\d.]+(px|rem|em|%|ch|vw|vh|pt)?|(clamp|calc|min|max)\(.*)$/i.test(first)) return 'length'
  if (/,|serif|monospace|system-ui|"|'/.test(first)) return 'font'
  return 'other'
}

function defaultDarkHalves(defaultsPath) {
  const halves = new Map()
  const css = readText(defaultsPath) ?? ''
  for (const { name, value } of scanDeclarations(css)) {
    if (!name.startsWith('dr-') || !value.startsWith('light-dark(')) continue
    const dark = splitTopLevel(value.slice(11, -1))[1]
    if (dark) halves.set(name.slice(3), dark.trim())
  }
  return halves
}

function deriveAccentTints(result) {
  if (!result.overrides['--dr-accent']) return
  for (const [token, value] of Object.entries(DERIVED_FROM_ACCENT)) {
    const fallbackIndex = result.fallbacks.findIndex((fallback) => fallback.token === token)
    if (fallbackIndex === -1) continue
    result.fallbacks.splice(fallbackIndex, 1)
    result.overrides['--dr-' + token] = value
    result.derived.push({ token })
  }
}

function composeCss(result) {
  const declarations = Object.entries(result.overrides).map(([name, value]) => '  ' + name + ': ' + value + ';')
  if (declarations.length === 0) return ''
  return '/* Report token override from ' + result.design + ', written by /deep-research:setup. */\n:root {\n' + declarations.join('\n') + '\n}\n'
}

// ---- CLI ----

function parseArgs(argv) {
  const options = { repo: process.cwd(), design: null, out: null, mode: 'report' }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--repo') options.repo = argv[++index]
    else if (arg === '--design') options.design = argv[++index]
    else if (arg === '--out') options.out = argv[++index]
    else if (arg === '--json') options.mode = 'json'
    else if (arg === '--css') options.mode = 'css'
    else throw new Error('usage: node extract-tokens.mjs [--repo <dir>] [--design <DESIGN.md>] [--out <override.css>] [--json | --css]')
  }
  return options
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  const result = extractTokens(options.repo, { designPath: options.design })
  if (options.out && result.css) {
    mkdirSync(dirname(resolve(options.out)), { recursive: true })
    writeFileSync(options.out, result.css)
  }
  if (options.mode === 'json') console.log(JSON.stringify({ ...result, report: formatReport(result) }, null, 2))
  else if (options.mode === 'css') process.stdout.write(result.css)
  else console.log(formatReport(result))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
