import { classes, decimalsOf, el, escapeXml, formatNumber } from './core.mjs'

export function drawTable(spec, prefix) {
  const accentColumn = spec.columns.indexOf(spec.accent)
  const accentRow = spec.rows.findIndex((row) => row.label === spec.accent)
  const captionId = `${prefix}-caption`

  const colgroup = el('colgroup', {}, [el('col', {}, null), ...spec.columns.map((_, index) => el('col', { class: index === accentColumn ? 'dr-compare__rec' : undefined }, null))].join(''))
  const head = el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, '<span class="dr-visually-hidden">Item</span>')
    + spec.columns.map((column, index) => el('th', { scope: 'col', 'data-recommended': index === accentColumn ? '' : undefined }, escapeXml(column))).join('')))
  const body = el('tbody', {}, spec.rows.map((row, rowIndex) => {
    const cells = row.cells.map((cell, index) => drawCell(cell, index === accentColumn || rowIndex === accentRow)).join('')
    return el('tr', { 'data-recommended-row': rowIndex === accentRow ? '' : undefined }, el('th', { scope: 'row' }, escapeXml(row.label)) + cells)
  }).join(''))

  const table = el('table', { id: prefix, class: classes('dr-compare', 'dr-chart-table'), style: `--dr-columns: ${spec.columns.length + 1}` }, el('caption', { id: captionId, class: 'dr-visually-hidden' }, escapeXml(spec.title)) + colgroup + head + body)
  return el('div', { class: 'dr-table-wrap', role: 'region', 'aria-labelledby': captionId, tabindex: '0' }, table)
}

function drawCell(cell, highlighted) {
  const text = typeof cell.value === 'number' ? formatNumber(cell.value, decimalsOf(cell.value)) : cell.value
  const content = escapeXml(cell.unit ? `${text} ${cell.unit}` : text)
  return el('td', { 'data-recommended': highlighted ? '' : undefined, 'data-claim': cell.claim_id }, el('span', { class: 'dr-num-cell' }, content))
}
