import { FONT, FigureError, VIEW_WIDTH, classes, decimalsOf, el, escapeXml, figureRoot, formatNumber, niceScale, textWidth, truncateToFit, unique } from './core.mjs'

const PAD = 8
const LABEL_CAP = 240
const LABEL_GAP = 10
const VALUE_GAP = 6
const MIN_PLOT_WIDTH = 120
const AXIS_HEIGHT = 44
const LEGEND_HEIGHT = 28
const SWATCH = 10
const LEGEND_GAP = 18
const BAR_RADIUS = 2
const LAYOUT = {
  hbar: { barHeight: 18, barGap: 0, groupGap: 10 },
  'grouped-bar': { barHeight: 14, barGap: 3, groupGap: 14 },
}

export function drawBars(spec, prefix) {
  const grouped = spec.kind === 'grouped-bar'
  const seriesNames = grouped ? (spec.series ?? unique(spec.data.map((datum) => datum.series))) : [null]
  const categories = unique(spec.data.map((datum) => datum.label))
  const decimals = Math.max(...spec.data.map((datum) => decimalsOf(datum.value)))
  const format = (value) => formatNumber(value, decimals)
  const valueOf = (label, series) => spec.data.find((datum) => datum.label === label && (series === null || datum.series === series))

  const labelWidth = Math.ceil(Math.max(...categories.map((label) => textWidth(drawnLabel(label), FONT.label))))
  const valueRoom = Math.max(...spec.data.map((datum) => textWidth(format(datum.value), FONT.label))) + VALUE_GAP + PAD
  const plot = { left: PAD + labelWidth + LABEL_GAP, right: VIEW_WIDTH - PAD - valueRoom }
  if (plot.right - plot.left < MIN_PLOT_WIDTH) {
    throw new FigureError('layout/narrow', 'labels and values leave less than 120px for the bars', { path: 'data', hint: 'shorten the labels or the number of decimals' })
  }
  const scale = niceScale(Math.max(...spec.data.map((datum) => datum.value)))
  const pixelsPerUnit = (plot.right - plot.left) / scale.max

  const { barHeight, barGap, groupGap } = LAYOUT[spec.kind]
  const groupHeight = seriesNames.length * barHeight + (seriesNames.length - 1) * barGap
  const top = (grouped ? LEGEND_HEIGHT : 0) + PAD
  const plotBottom = top + categories.length * (groupHeight + groupGap)

  const rows = categories.map((label, index) => {
    const groupTop = top + index * (groupHeight + groupGap) + groupGap / 2
    const bars = seriesNames.map((series, seriesIndex) => {
      const datum = valueOf(label, series)
      const y = groupTop + seriesIndex * (barHeight + barGap)
      const width = datum.value * pixelsPerUnit
      return el('rect', { class: barClass(spec, series, seriesIndex, label), x: plot.left, y, width, height: barHeight, rx: BAR_RADIUS }, null)
        + el('text', { class: 'dr-chart__value', x: plot.left + width + VALUE_GAP, y: baseline(y + barHeight / 2, FONT.label), 'font-size': FONT.label }, escapeXml(format(datum.value)))
    })
    const labelY = baseline(groupTop + groupHeight / 2, FONT.label)
    const text = el('text', { class: classes('dr-chart__label', !grouped && label === spec.accent && 'dr-chart__label--accent'), x: plot.left - LABEL_GAP, y: labelY, 'text-anchor': 'end', 'font-size': FONT.label }, labelText(label))
    return text + bars.join('')
  })

  const grid = scale.ticks.map((tick) => {
    const x = plot.left + tick * pixelsPerUnit
    return el('line', { class: tick === 0 ? 'dr-chart__axis' : 'dr-chart__grid', x1: x, x2: x, y1: top, y2: plotBottom }, null)
      + el('text', { class: 'dr-chart__tick', x, y: plotBottom + 16, 'text-anchor': 'middle', 'font-size': FONT.small }, escapeXml(formatNumber(tick, scale.decimals)))
  }).join('')
  const axisTitle = el('text', { class: 'dr-chart__axis-title', x: (plot.left + plot.right) / 2, y: plotBottom + 34, 'text-anchor': 'middle', 'font-size': FONT.small }, escapeXml(spec.unit))
  const legend = grouped ? drawLegend(seriesNames, spec) : ''

  return figureRoot({
    prefix,
    kind: spec.kind,
    title: spec.title,
    description: describe(spec, categories, seriesNames, valueOf, format),
    height: plotBottom + AXIS_HEIGHT,
    body: legend + grid + rows.join('') + axisTitle,
  })
}

// One warning per label drawn shortened, at the first datum that carries it.
export function shortenedLabels(spec) {
  const firstIndexOf = new Map()
  spec.data.forEach((datum, index) => firstIndexOf.has(datum.label) || firstIndexOf.set(datum.label, index))
  return [...firstIndexOf]
    .filter(([label]) => drawnLabel(label) !== label)
    .map(([label, index]) => ({
      code: 'text/shortened',
      path: `data[${index}].label`,
      message: `label "${label}" is wider than the ${LABEL_CAP}px available and is drawn shortened`,
      hint: `shorten the label to about ${Array.from(drawnLabel(label)).length - 1} characters to show it whole`,
    }))
}

const drawnLabel = (label) => truncateToFit(label, FONT.label, LABEL_CAP)

// A shortened label keeps its whole text as the tooltip; the figure's description states it too.
function labelText(label) {
  const drawn = drawnLabel(label)
  return drawn === label ? escapeXml(label) : el('title', {}, escapeXml(label)) + escapeXml(drawn)
}

const baseline = (center, fontSize) => center + fontSize * 0.35

function barClass(spec, series, seriesIndex, label) {
  const grouped = series !== null
  const focal = grouped ? series === spec.accent : label === spec.accent
  return classes('dr-chart__bar', grouped && `dr-chart__bar--s${seriesIndex}`, focal && 'dr-chart__bar--accent')
}

function drawLegend(seriesNames, spec) {
  let x = PAD
  return seriesNames.map((name, index) => {
    const entry = el('rect', { class: barClass(spec, name, index, null), x, y: PAD, width: SWATCH, height: SWATCH, rx: BAR_RADIUS }, null)
      + el('text', { class: 'dr-chart__label', x: x + SWATCH + 6, y: baseline(PAD + SWATCH / 2, FONT.small), 'font-size': FONT.small }, escapeXml(name))
    x += SWATCH + 6 + textWidth(name, FONT.small) + LEGEND_GAP
    return entry
  }).join('')
}

function describe(spec, categories, seriesNames, valueOf, format) {
  const parts = categories.map((label) => {
    const values = seriesNames.map((series) => {
      const value = format(valueOf(label, series).value)
      return series === null ? value : `${series} ${value}`
    })
    return `${label}: ${values.join(', ')}`
  })
  const kind = spec.kind === 'hbar' ? 'Horizontal bar chart' : 'Grouped horizontal bar chart'
  return `${kind} in ${spec.unit}, axis from zero. ${parts.join('; ')}.`
}
