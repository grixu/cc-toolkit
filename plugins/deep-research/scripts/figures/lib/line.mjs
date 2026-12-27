import { FONT, FigureError, VIEW_WIDTH, classes, decimalsOf, el, ensureFits, escapeXml, figureRoot, formatNumber, niceScale, textWidth, unique } from './core.mjs'

const PAD = 8
const TOP = 26
const PLOT_HEIGHT = 180
const AXIS_HEIGHT = 30
const TICK_GAP = 8
const END_LABEL_GAP = 10
const END_LABEL_CAP = 150
const MIN_LABEL_SPACING = 14
const POINT_RADIUS = 3.5
const MIN_PLOT_WIDTH = 160

export function drawLine(spec, prefix) {
  const seriesNames = lineSeries(spec)
  const xLabels = unique(spec.data.map((datum) => datum.label))
  const decimals = Math.max(...spec.data.map((datum) => decimalsOf(datum.value)))
  const format = (value) => formatNumber(value, decimals)
  const valueAt = (series, label) => spec.data.find((datum) => datum.label === label && (datum.series ?? seriesNames[0]) === series).value

  const scale = niceScale(Math.max(...spec.data.map((datum) => datum.value)))
  const tickLabels = scale.ticks.map((tick) => formatNumber(tick, scale.decimals))
  const tickWidth = Math.max(...tickLabels.map((text) => textWidth(text, FONT.small)))
  const endLabels = seriesNames.map((series) => endLabelText(series, valueAt(series, xLabels.at(-1)), format))
  const endWidth = Math.max(...endLabels.map((text) => textWidth(text, FONT.label)))
  seriesNames.forEach((series, index) => ensureFits(endLabels[index], FONT.label, END_LABEL_CAP, { path: 'series', what: 'series label' }))

  const plot = { left: PAD + tickWidth + TICK_GAP, right: VIEW_WIDTH - PAD - END_LABEL_GAP - endWidth, top: TOP, bottom: TOP + PLOT_HEIGHT }
  if (plot.right - plot.left < MIN_PLOT_WIDTH) throw new FigureError('layout/narrow', 'series labels leave too little room for the lines', { path: 'series', hint: 'shorten the series names' })

  const xAt = (index) => (xLabels.length === 1 ? (plot.left + plot.right) / 2 : plot.left + index * (plot.right - plot.left) / (xLabels.length - 1))
  const yAt = (value) => plot.bottom - value / scale.max * PLOT_HEIGHT
  const xSpacing = xLabels.length === 1 ? Infinity : (plot.right - plot.left) / (xLabels.length - 1)
  spec.data.forEach((datum, index) => ensureFits(datum.label, FONT.small, Math.min(xSpacing - 6, 120), { path: `data[${index}].label` }))

  const grid = scale.ticks.map((tick, index) => el('line', { class: tick === 0 ? 'dr-chart__axis' : 'dr-chart__grid', x1: plot.left, x2: plot.right, y1: yAt(tick), y2: yAt(tick) }, null)
    + el('text', { class: 'dr-chart__tick', x: plot.left - TICK_GAP, y: yAt(tick) + FONT.small * 0.35, 'text-anchor': 'end', 'font-size': FONT.small }, escapeXml(tickLabels[index]))).join('')
  const xAxis = xLabels.map((label, index) => el('text', { class: 'dr-chart__tick', x: xAt(index), y: plot.bottom + 18, 'text-anchor': 'middle', 'font-size': FONT.small }, escapeXml(label))).join('')
  const unitTitle = el('text', { class: 'dr-chart__axis-title', x: PAD, y: 14, 'font-size': FONT.small }, escapeXml(spec.unit))

  const lines = seriesNames.map((series, index) => {
    const points = xLabels.map((label, position) => [xAt(position), yAt(valueAt(series, label))])
    const style = classes(`dr-chart__line--s${index}`, series === spec.accent && 'dr-chart__line--accent')
    return el('polyline', { class: classes('dr-chart__line', style), points: points.map((point) => point.map((n) => Math.round(n * 100) / 100).join(',')).join(' ') }, null)
      + points.map(([x, y]) => el('circle', { class: classes('dr-chart__point', style), cx: x, cy: y, r: POINT_RADIUS }, null)).join('')
  }).join('')

  const ends = spreadLabels(seriesNames.map((series) => yAt(valueAt(series, xLabels.at(-1)))))
  const endTexts = seriesNames.map((series, index) => el('text', {
    class: classes('dr-chart__label', series === spec.accent && 'dr-chart__label--accent'),
    x: plot.right + END_LABEL_GAP,
    y: ends[index] + FONT.label * 0.35,
    'font-size': FONT.label,
  }, escapeXml(endLabels[index]))).join('')

  return figureRoot({
    prefix,
    kind: 'line',
    title: spec.title,
    description: describe(spec, seriesNames, xLabels, valueAt, format),
    height: plot.bottom + AXIS_HEIGHT,
    body: grid + xAxis + unitTitle + lines + endTexts,
  })
}

function lineSeries(spec) {
  if (spec.series) return spec.series
  const named = unique(spec.data.map((datum) => datum.series).filter((name) => name !== undefined))
  return named.length ? named : ['']
}

const endLabelText = (series, value, format) => (series ? `${series} ${format(value)}` : format(value))

function spreadLabels(centers) {
  const order = centers.map((center, index) => ({ center, index })).sort((a, b) => a.center - b.center)
  order.forEach((entry, position) => {
    if (position > 0) entry.center = Math.max(entry.center, order[position - 1].center + MIN_LABEL_SPACING)
  })
  const placed = []
  order.forEach(({ center, index }) => { placed[index] = center })
  return placed
}

function describe(spec, seriesNames, xLabels, valueAt, format) {
  const parts = seriesNames.map((series) => {
    const values = xLabels.map((label) => `${label} ${format(valueAt(series, label))}`).join(', ')
    return series ? `${series}: ${values}` : values
  })
  return `Line chart in ${spec.unit}, axis from zero. ${parts.join('; ')}.`
}
