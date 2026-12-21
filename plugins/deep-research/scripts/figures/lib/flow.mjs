import { FONT, VIEW_WIDTH, classes, el, escapeXml, figureRoot, wrapWords } from './core.mjs'

const PAD = 8
const GAP = 40
const NODE_PAD_X = 8
const NODE_PAD_Y = 10
const LABEL_LINE = 16
const DETAIL_LINE = 14
const DETAIL_SPACE = 4
const MAX_LABEL_LINES = 3
const MAX_DETAIL_LINES = 4
const EDGE_LANE = 22
const EDGE_LABEL_MARGIN = 6
const EDGE_LABEL_RISE = 8
const NODE_RADIUS = 4
const ARROW_INSET = 3

export function drawFlow(spec, prefix) {
  const count = spec.nodes.length
  const nodeWidth = (VIEW_WIDTH - 2 * PAD - (count - 1) * GAP) / count
  const textWidthLimit = nodeWidth - 2 * NODE_PAD_X
  const hasEdgeLabels = spec.edges.some((edge) => edge.label)

  const texts = spec.nodes.map((node, index) => ({
    label: wrapWords(node.label, FONT.node, textWidthLimit, { path: `nodes[${index}].label`, maxLines: MAX_LABEL_LINES }),
    detail: node.detail ? wrapWords(node.detail, FONT.small, textWidthLimit, { path: `nodes[${index}].detail`, maxLines: MAX_DETAIL_LINES, what: 'detail' }) : [],
  }))
  const nodeHeight = Math.max(...texts.map(({ label, detail }) => 2 * NODE_PAD_Y + label.length * LABEL_LINE + (detail.length ? DETAIL_SPACE + detail.length * DETAIL_LINE : 0)))
  const top = PAD + (hasEdgeLabels ? EDGE_LANE : 0)
  const arrowY = top + NODE_PAD_Y + FONT.node / 2 + 1
  const xOf = (index) => PAD + index * (nodeWidth + GAP)

  const nodes = spec.nodes.map((node, index) => drawNode(node, texts[index], { x: xOf(index), y: top, width: nodeWidth, height: nodeHeight }, node.id === spec.accent)).join('')
  const edges = spec.edges.map((edge, edgeIndex) => {
    const from = spec.nodes.findIndex((node) => node.id === edge.from)
    return drawEdge(edge, edgeIndex, { x: xOf(from) + nodeWidth, y: arrowY, laneY: top - EDGE_LABEL_RISE, nodeWidth }, prefix)
  }).join('')
  const marker = el('defs', {}, el('marker', { id: `${prefix}-arrow`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' }, el('path', { class: 'dr-chart__arrowhead', d: 'M0 0L10 5L0 10z' }, null)))

  return figureRoot({
    prefix,
    kind: 'flow',
    title: spec.title,
    description: describe(spec),
    height: top + nodeHeight + PAD,
    body: marker + nodes + edges,
  })
}

function drawNode(node, text, box, focal) {
  const centerX = box.x + box.width / 2
  const labelTexts = text.label.map((line, index) => el('text', {
    class: 'dr-chart__node-label', x: centerX, y: box.y + NODE_PAD_Y + LABEL_LINE * index + FONT.node, 'text-anchor': 'middle', 'font-size': FONT.node,
  }, escapeXml(line))).join('')
  const detailTop = box.y + NODE_PAD_Y + text.label.length * LABEL_LINE + DETAIL_SPACE
  const detailTexts = text.detail.map((line, index) => el('text', {
    class: 'dr-chart__node-detail', x: centerX, y: detailTop + DETAIL_LINE * index + FONT.small, 'text-anchor': 'middle', 'font-size': FONT.small,
  }, escapeXml(line))).join('')
  const rect = el('rect', { class: classes('dr-chart__node', focal && 'dr-chart__node--accent'), x: box.x, y: box.y, width: box.width, height: box.height, rx: NODE_RADIUS }, null)
  return el('g', { 'data-node': node.id }, rect + labelTexts + detailTexts)
}

function drawEdge(edge, index, { x, y, laneY, nodeWidth }, prefix) {
  const arrow = el('line', { class: 'dr-chart__edge', x1: x + ARROW_INSET, x2: x + GAP - ARROW_INSET, y1: y, y2: y, 'marker-end': `url(#${prefix}-arrow)` }, null)
  if (!edge.label) return arrow
  const [line] = wrapWords(edge.label, FONT.small, nodeWidth + GAP - EDGE_LABEL_MARGIN, { path: `edges[${index}].label`, maxLines: 1, what: 'edge label' })
  return arrow + el('text', { class: 'dr-chart__edge-label', x: x + GAP / 2, y: laneY + FONT.small * 0.35, 'text-anchor': 'middle', 'font-size': FONT.small }, escapeXml(line))
}

function describe(spec) {
  const steps = spec.nodes.map((node) => (node.detail ? `${node.label} (${node.detail})` : node.label))
  const joins = spec.edges.filter((edge) => edge.label).map((edge) => {
    const from = spec.nodes.find((node) => node.id === edge.from)
    const to = spec.nodes.find((node) => node.id === edge.to)
    return `${from.label} to ${to.label}: ${edge.label}`
  })
  const labelled = joins.length ? ` Arrow labels: ${joins.join('; ')}.` : ''
  return `Flow diagram, left to right: ${steps.join(' → ')}.${labelled}`
}
