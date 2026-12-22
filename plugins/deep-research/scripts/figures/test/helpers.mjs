import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const FIGURES_CSS = join(HERE, '..', 'figures.css')
export const TOKENS_CSS = join(HERE, '..', '..', '..', 'assets', 'report', 'tokens.css')

const SOURCE = ['S1']

export const hbarSpec = (overrides = {}) => ({
  id: 'runner-price',
  kind: 'hbar',
  title: 'GitHub-hosted runner price per minute',
  unit: 'USD/min',
  accent: 'Linux 2-core x64',
  source_ids: SOURCE,
  data: [
    datum('Linux 2-core x64', 0.006, 'C3'),
    datum('Linux 2-core arm64', 0.005, 'C4'),
    datum('Windows 2-core x64', 0.010, 'C5'),
    datum('macOS 3- or 4-core', 0.062, 'C6'),
  ],
  ...overrides,
})

export const groupedSpec = (overrides = {}) => ({
  id: 'runner-cost',
  kind: 'grouped-bar',
  title: 'Cost of 1 and 10 billed minutes',
  unit: 'USD',
  accent: 'macOS',
  source_ids: SOURCE,
  series: ['Linux x64', 'Windows', 'macOS'],
  data: [
    datum('1 min', 0.006, 'C3', { series: 'Linux x64' }),
    datum('1 min', 0.010, 'C5', { series: 'Windows' }),
    datum('1 min', 0.062, 'C6', { series: 'macOS' }),
    datum('10 min', 0.06, 'C3', { series: 'Linux x64' }),
    datum('10 min', 0.1, 'C5', { series: 'Windows' }),
    datum('10 min', 0.62, 'C6', { series: 'macOS' }),
  ],
  ...overrides,
})

export const lineSpec = (overrides = {}) => ({
  id: 'runner-growth',
  kind: 'line',
  title: 'Cost by billed minutes',
  unit: 'USD',
  accent: 'macOS',
  source_ids: SOURCE,
  series: ['Linux x64', 'macOS'],
  data: [
    datum('1 min', 0.006, 'C3', { series: 'Linux x64' }),
    datum('10 min', 0.06, 'C3', { series: 'Linux x64' }),
    datum('60 min', 0.36, 'C3', { series: 'Linux x64' }),
    datum('1 min', 0.062, 'C6', { series: 'macOS' }),
    datum('10 min', 0.62, 'C6', { series: 'macOS' }),
    datum('60 min', 3.72, 'C6', { series: 'macOS' }),
  ],
  ...overrides,
})

export const tableSpec = (overrides = {}) => ({
  id: 'runner-table',
  kind: 'compare-table',
  title: 'Runner price per minute by size',
  accent: 'Windows',
  source_ids: SOURCE,
  columns: ['Linux', 'Windows', 'macOS'],
  rows: [
    { label: '2-core', cells: [cell(0.006, 'C3'), cell(0.010, 'C5'), cell('n/a', 'C7')] },
    { label: '3- or 4-core', cells: [cell('n/a', 'C8'), cell('n/a', 'C9'), cell(0.062, 'C6')] },
  ],
  ...overrides,
})

export const flowSpec = (overrides = {}) => ({
  id: 'pipeline',
  kind: 'flow',
  title: 'The research pipeline',
  accent: 'verify',
  source_ids: SOURCE,
  nodes: [
    { id: 'plan', label: 'Plan', detail: 'questions and scope' },
    { id: 'search', label: 'Search', detail: 'primary sources first' },
    { id: 'extract', label: 'Extract claims' },
    { id: 'verify', label: 'Verify', detail: 'quote must appear in the page' },
    { id: 'write', label: 'Write' },
  ],
  edges: [
    { from: 'plan', to: 'search', label: 'queries' },
    { from: 'search', to: 'extract', label: 'pages' },
    { from: 'extract', to: 'verify', label: 'claims' },
    { from: 'verify', to: 'write', label: 'verified only' },
  ],
  ...overrides,
})

export function datum(label, value, claimId, extra = {}) {
  return { label, value, claim_id: claimId, source_ids: SOURCE, ...extra }
}

function cell(value, claimId) {
  return { value, claim_id: claimId, source_ids: SOURCE }
}

export const idsIn = (markup) => [...markup.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1])

export const referencesIn = (markup) => [
  ...[...markup.matchAll(/url\(#([^)]+)\)/g)].map((match) => match[1]),
  ...[...markup.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]),
  ...[...markup.matchAll(/aria-(?:labelledby|describedby)="([^"]+)"/g)].flatMap((match) => match[1].split(' ')),
]

export function rects(markup, className) {
  return [...markup.matchAll(/<rect class="([^"]*)" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)]
    .filter((match) => match[1].split(' ').includes(className))
    .map((match) => ({ x: Number(match[2]), width: Number(match[3]) }))
}

export const readText = (path) => readFileSync(path, 'utf8')

function tokenPair(css, name) {
  const match = new RegExp('--' + name + ':\\s*light-dark\\(oklch\\(([^)]+)\\),\\s*oklch\\(([^)]+)\\)\\)').exec(css)
  const parse = (text) => text.trim().split(/\s+/).map(Number)
  return { light: parse(match[1]), dark: parse(match[2]) }
}

export function tokenColours(name) {
  return tokenPair(readText(TOKENS_CSS), name)
}

function toOklab([lightness, chroma, hue]) {
  const radians = hue * Math.PI / 180
  return [lightness, chroma * Math.cos(radians), chroma * Math.sin(radians)]
}

export function mixOklab(first, second, firstShare) {
  const [a, b] = [toOklab(first), toOklab(second)]
  return a.map((value, index) => value * firstShare + b[index] * (1 - firstShare))
}

function relativeLuminance([lightness, a, b]) {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const red = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const green = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const blue = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  const clamp = (value) => Math.min(1, Math.max(0, value))
  return 0.2126 * clamp(red) + 0.7152 * clamp(green) + 0.0722 * clamp(blue)
}

export function contrastRatio(oklabA, oklabB) {
  const [lighter, darker] = [relativeLuminance(oklabA), relativeLuminance(oklabB)].sort((x, y) => y - x)
  return (lighter + 0.05) / (darker + 0.05)
}

export const oklabOf = (lch) => toOklab(lch)
