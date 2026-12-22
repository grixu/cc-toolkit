import { unique } from './core.mjs'

export const KINDS = ['hbar', 'grouped-bar', 'line', 'compare-table', 'flow']
export const LIMITS = { bars: 12, points: 36, series: 3, nodes: 7, rows: 12, columns: 6, title: 90 }

const ID_PATTERN = /^[a-z0-9-]+$/
const CHART_KINDS = ['hbar', 'grouped-bar', 'line']
const SPEC_KEYS = ['id', 'kind', 'title', 'unit', 'source_ids', 'accent', 'series', 'data', 'nodes', 'columns', 'rows', 'edges']
const DATUM_KEYS = ['label', 'series', 'value', 'claim_id', 'unit', 'source_ids']
const NODE_KEYS = ['id', 'label', 'detail', 'source_ids']
const ROW_KEYS = ['label', 'cells']
const CELL_KEYS = ['value', 'unit', 'claim_id', 'source_ids']
const EDGE_KEYS = ['from', 'to', 'label']

export function validateSpec(spec) {
  const check = new Checker()
  const { fail, errors } = check

  if (!check.isObject(spec, '')) return errors
  check.knownKeys(spec, SPEC_KEYS, '')
  checkHeader(spec, check)
  if (!KINDS.includes(spec.kind)) return errors

  if (spec.kind === 'flow') checkFlow(spec, check, fail)
  else if (spec.kind === 'compare-table') checkTable(spec, check, fail)
  else checkChart(spec, check, fail)

  return errors
}

class Checker {
  errors = []

  fail = (code, path, message, hint) => {
    this.errors.push({ code, path, message, hint })
  }

  isObject(value, path) {
    if (value && typeof value === 'object' && !Array.isArray(value)) return true
    this.fail('spec/type', path, 'expected an object', 'pass one figure spec as a JSON object')
    return false
  }

  knownKeys(object, allowed, path) {
    for (const key of Object.keys(object)) {
      if (allowed.includes(key)) continue
      this.fail('spec/unknown-field', join(path, key), `unknown field "${key}"`, `remove it; allowed fields here: ${allowed.join(', ')}`)
    }
  }

  string(object, key, path, { required = true, max } = {}) {
    const value = object[key]
    const at = join(path, key)
    if (value === undefined) {
      if (required) this.fail('spec/missing', at, `"${key}" is required`, `add a non-empty string "${key}"`)
      return false
    }
    if (typeof value !== 'string' || value.trim() === '') {
      this.fail('spec/type', at, `"${key}" must be a non-empty string`, `set "${key}" to text`)
      return false
    }
    if (max && value.length > max) {
      this.fail('spec/too-long', at, `"${key}" is ${value.length} characters; the limit is ${max}`, `shorten "${key}" to ${max} characters or fewer`)
      return false
    }
    return true
  }

  array(object, key, path, { min = 0, max = Infinity } = {}) {
    const value = object[key]
    const at = join(path, key)
    if (!Array.isArray(value)) {
      this.fail(value === undefined ? 'spec/missing' : 'spec/type', at, `"${key}" must be an array`, `add "${key}" as a list`)
      return false
    }
    if (value.length < min) {
      this.fail('spec/too-few', at, `"${key}" needs at least ${min} entries`, `add entries to "${key}"`)
      return false
    }
    if (value.length > max) {
      this.fail('spec/cap', at, `"${key}" has ${value.length} entries; the limit is ${max}`, `keep the ${max} most relevant entries or split the figure`)
      return false
    }
    return true
  }

  sourceIds(object, path, parentIds) {
    const at = join(path, 'source_ids')
    if (!this.array(object, 'source_ids', path, { min: 1 })) return
    object.source_ids.forEach((id, index) => {
      if (typeof id !== 'string' || id === '') this.fail('spec/type', `${at}[${index}]`, 'a source id must be a non-empty string', 'use ids such as "S1"')
      else if (parentIds && !parentIds.includes(id)) {
        this.fail('source/not-in-figure', `${at}[${index}]`, `source "${id}" is not listed in the figure's source_ids`, `add "${id}" to the spec's source_ids or cite another source`)
      }
    })
  }

  number(object, key, path) {
    const value = object[key]
    const at = join(path, key)
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return true
    const message = typeof value === 'number' && Number.isFinite(value) ? `"${key}" is negative` : `"${key}" must be a finite number`
    this.fail('spec/value', at, message, 'axes start at zero, so only values of 0 or more can be drawn; use compare-table for other numbers')
    return false
  }

  unique(values, path, what) {
    const seen = new Set()
    values.forEach(({ key, at }) => {
      if (seen.has(key)) this.fail('spec/duplicate', at, `duplicate ${what} "${key}"`, `give each ${what} one entry`)
      seen.add(key)
    })
  }
}

const join = (path, key) => (path ? `${path}.${key}` : key)

function checkHeader(spec, check) {
  if (check.string(spec, 'id', '') && !ID_PATTERN.test(spec.id)) {
    check.fail('spec/id', 'id', `id "${spec.id}" has characters outside a-z, 0-9 and "-"`, 'use a kebab-case slug such as "runner-price"')
  }
  if (spec.kind === undefined) check.fail('spec/missing', 'kind', '"kind" is required', `set kind to one of: ${KINDS.join(', ')}`)
  else if (!KINDS.includes(spec.kind)) check.fail('spec/kind', 'kind', `unknown kind "${spec.kind}"`, `use one of: ${KINDS.join(', ')}`)
  check.string(spec, 'title', '', { max: LIMITS.title })
  check.sourceIds(spec, '', null)
  if (spec.unit !== undefined) check.string(spec, 'unit', '')
  if (spec.accent !== undefined) check.string(spec, 'accent', '')
}

function checkChart(spec, check, fail) {
  if (!check.string(spec, 'unit', '')) return
  if (!check.array(spec, 'data', '', { min: 1, max: spec.kind === 'line' ? LIMITS.points : LIMITS.bars })) return
  const errorsBefore = check.errors.length
  const multiSeries = spec.kind === 'grouped-bar' || hasSeveralSeries(spec)

  spec.data.forEach((datum, index) => {
    const path = `data[${index}]`
    if (!check.isObject(datum, path)) return
    check.knownKeys(datum, DATUM_KEYS, path)
    check.string(datum, 'label', path)
    check.string(datum, 'claim_id', path)
    check.number(datum, 'value', path)
    check.sourceIds(datum, path, Array.isArray(spec.source_ids) ? spec.source_ids : null)
    if (datum.unit !== undefined && datum.unit !== spec.unit) {
      fail('spec/unit', `${path}.unit`, `unit "${datum.unit}" differs from the figure's unit "${spec.unit}"`, 'one axis has one unit: drop the datum unit or split the figure')
    }
    if (multiSeries && datum.series === undefined) fail('spec/missing', `${path}.series`, 'series is required on every datum of a grouped or multi-series chart', 'set "series" on this datum to one of the figure\'s series')
    if (!multiSeries && spec.kind === 'hbar' && datum.series !== undefined) fail('spec/unknown-field', `${path}.series`, 'hbar has no series', 'remove "series", or use kind grouped-bar')
  })
  if (check.errors.length > errorsBefore) return

  if (spec.kind === 'hbar') checkBarAccent(spec, check, fail)
  else checkSeries(spec, check, fail, multiSeries)
}

function hasSeveralSeries(spec) {
  const names = unique(spec.data.map((datum) => datum && datum.series).filter((name) => name !== undefined))
  return names.length > 1 || (Array.isArray(spec.series) && spec.series.length > 1)
}

function checkBarAccent(spec, check, fail) {
  const labels = spec.data.map((datum, index) => ({ key: datum.label, at: `data[${index}].label` }))
  check.unique(labels, 'data', 'label')
  if (spec.accent !== undefined && !labels.some(({ key }) => key === spec.accent)) {
    fail('accent/unknown', 'accent', `accent "${spec.accent}" matches no label`, `set accent to one of: ${labels.map(({ key }) => key).join('; ')}`)
  }
}

function checkSeries(spec, check, fail, multiSeries) {
  const names = spec.series === undefined ? unique(spec.data.map((datum) => datum.series).filter((name) => name !== undefined)) : spec.series
  if (spec.series !== undefined && !check.array(spec, 'series', '', { min: 1, max: LIMITS.series })) return
  if (spec.series === undefined && names.length > LIMITS.series) {
    fail('spec/cap', 'series', `${names.length} series used; the limit is ${LIMITS.series}`, 'keep at most 3 series')
    return
  }
  spec.data.forEach((datum, index) => {
    if (datum.series !== undefined && !names.includes(datum.series)) {
      fail('series/unknown', `data[${index}].series`, `series "${datum.series}" is not in the figure's series`, `use one of: ${names.join('; ')}`)
    }
  })
  check.unique(spec.data.map((datum, index) => ({ key: `${datum.label}/${datum.series ?? ''}`, at: `data[${index}]` })), 'data', 'label and series pair')
  if (spec.accent !== undefined && (!multiSeries || !names.includes(spec.accent))) {
    fail('accent/unknown', 'accent', `accent "${spec.accent}" matches no series`, multiSeries ? `set accent to one of: ${names.join('; ')}` : 'drop accent, or add series so one can be highlighted')
  }
  checkSeriesGrid(spec, fail, names, multiSeries)
}

function checkSeriesGrid(spec, fail, names, multiSeries) {
  if (!multiSeries) return
  const labels = unique(spec.data.map((datum) => datum.label))
  for (const name of names) {
    const missing = labels.filter((label) => !spec.data.some((datum) => datum.series === name && datum.label === label))
    if (missing.length) fail('series/gap', 'data', `series "${name}" has no value at ${missing.join(', ')}`, 'give every series a value at every x label')
  }
}

function checkTable(spec, check, fail) {
  if (!check.array(spec, 'columns', '', { min: 2, max: LIMITS.columns })) return
  spec.columns.forEach((column, index) => {
    if (typeof column !== 'string' || column.trim() === '') fail('spec/type', `columns[${index}]`, 'a column must be a non-empty string', 'name every column')
  })
  if (!check.array(spec, 'rows', '', { min: 1, max: LIMITS.rows })) return

  spec.rows.forEach((row, rowIndex) => {
    const path = `rows[${rowIndex}]`
    if (!check.isObject(row, path)) return
    check.knownKeys(row, ROW_KEYS, path)
    check.string(row, 'label', path)
    if (!check.array(row, 'cells', path, { min: 1 })) return
    if (row.cells.length !== spec.columns.length) {
      fail('table/cells', `${path}.cells`, `row has ${row.cells.length} cells for ${spec.columns.length} columns`, 'give each row exactly one cell per column')
    }
    row.cells.forEach((cell, cellIndex) => checkCell(cell, `${path}.cells[${cellIndex}]`, spec, check, fail))
  })

  const rowLabels = spec.rows.map((row) => row && row.label)
  if (spec.accent !== undefined && !rowLabels.includes(spec.accent) && !spec.columns.includes(spec.accent)) {
    fail('accent/unknown', 'accent', `accent "${spec.accent}" matches no row or column`, `set accent to one of: ${[...rowLabels, ...spec.columns].join('; ')}`)
  }
  if (spec.accent !== undefined && rowLabels.includes(spec.accent) && spec.columns.includes(spec.accent)) {
    fail('accent/ambiguous', 'accent', `"${spec.accent}" names both a row and a column`, 'rename the row or the column so the highlight is unambiguous')
  }
}

function checkCell(cell, path, spec, check, fail) {
  if (!check.isObject(cell, path)) return
  check.knownKeys(cell, CELL_KEYS, path)
  check.string(cell, 'claim_id', path)
  check.sourceIds(cell, path, Array.isArray(spec.source_ids) ? spec.source_ids : null)
  const { value } = cell
  const usable = (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value !== '')
  if (!usable) fail('spec/value', `${path}.value`, 'cell value must be a finite number or a non-empty string', 'set "value" to the verified number or text')
  if (cell.unit !== undefined && typeof cell.unit !== 'string') fail('spec/type', `${path}.unit`, 'unit must be a string', 'use text such as "USD/min"')
}

function checkFlow(spec, check, fail) {
  if (!check.array(spec, 'nodes', '', { min: 2, max: LIMITS.nodes })) return
  if (!check.array(spec, 'edges', '')) return
  spec.nodes.forEach((node, index) => {
    const path = `nodes[${index}]`
    if (!check.isObject(node, path)) return
    check.knownKeys(node, NODE_KEYS, path)
    check.string(node, 'id', path)
    check.string(node, 'label', path)
    if (node.detail !== undefined) check.string(node, 'detail', path)
  })
  const ids = spec.nodes.map((node) => node && node.id)
  check.unique(spec.nodes.map((node, index) => ({ key: node && node.id, at: `nodes[${index}].id` })), 'nodes', 'node id')
  if (spec.accent !== undefined && !ids.includes(spec.accent)) {
    fail('accent/unknown', 'accent', `accent "${spec.accent}" matches no node id`, `set accent to one of: ${ids.join(', ')}`)
  }
  spec.edges.forEach((edge, index) => checkEdge(edge, `edges[${index}]`, ids, check, fail))
}

function checkEdge(edge, path, ids, check, fail) {
  if (!check.isObject(edge, path)) return
  check.knownKeys(edge, EDGE_KEYS, path)
  const from = ids.indexOf(edge.from)
  const to = ids.indexOf(edge.to)
  if (from < 0) fail('edge/unknown-node', `${path}.from`, `edge starts at unknown node "${edge.from}"`, `use one of: ${ids.join(', ')}`)
  if (to < 0) fail('edge/unknown-node', `${path}.to`, `edge ends at unknown node "${edge.to}"`, `use one of: ${ids.join(', ')}`)
  if (from >= 0 && to >= 0 && to !== from + 1) {
    fail('edge/not-adjacent', path, `edge ${edge.from} -> ${edge.to} does not join neighbouring nodes`, 'flow draws one left-to-right row; list nodes in order and join each to the next, or use a skill for fan-out')
  }
  if (edge.label !== undefined) check.string(edge, 'label', path)
}
