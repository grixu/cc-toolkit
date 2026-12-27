import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validate } from '../index.mjs'
import { flowSpec, groupedSpec, hbarSpec, lineSpec, tableSpec } from './helpers.mjs'

const firstError = (spec) => validate(spec).errors[0]

test('every kind accepts a well-formed runner spec', () => {
  for (const spec of [hbarSpec(), groupedSpec(), lineSpec(), tableSpec(), flowSpec()]) {
    assert.deepEqual(validate(spec), { ok: true, errors: [], warnings: [] })
  }
})

test('every error carries a code, a path, a message and a repair hint', () => {
  const { ok, errors } = validate({ kind: 'hbar', title: 'x', source_ids: [] })

  assert.equal(ok, false)
  assert.ok(errors.length >= 3)
  for (const error of errors) {
    assert.ok(error.code && error.message && error.hint, JSON.stringify(error))
    assert.equal(typeof error.path, 'string')
  }
})

test('a chart without a unit says where to add it', () => {
  const error = firstError(hbarSpec({ unit: undefined }))

  assert.equal(error.path, 'unit')
  assert.equal(error.code, 'spec/missing')
  assert.match(error.hint, /unit/)
})

test('a negative value is refused because the axis starts at zero', () => {
  const spec = hbarSpec({ accent: undefined })
  spec.data[1].value = -0.005
  const error = firstError(spec)

  assert.equal(error.path, 'data[1].value')
  assert.match(error.hint, /start at zero/)
})

test('a datum citing a source the figure does not list is refused', () => {
  const spec = hbarSpec()
  spec.data[2].source_ids = ['S2']

  assert.deepEqual(firstError(spec), {
    code: 'source/not-in-figure',
    path: 'data[2].source_ids[0]',
    message: 'source "S2" is not listed in the figure\'s source_ids',
    hint: 'add "S2" to the spec\'s source_ids or cite another source',
  })
})

test('an accent that matches nothing lists the valid choices', () => {
  const error = firstError(hbarSpec({ accent: 'Linux' }))

  assert.equal(error.code, 'accent/unknown')
  assert.match(error.hint, /Linux 2-core x64; Linux 2-core arm64; Windows 2-core x64; macOS 3- or 4-core/)
})

test('an unknown field is refused and the allowed ones are named', () => {
  const error = firstError(hbarSpec({ colour: 'red' }))

  assert.equal(error.code, 'spec/unknown-field')
  assert.equal(error.path, 'colour')
  assert.match(error.hint, /allowed fields/)
})

test('caps are enforced: 12 bars, 3 series, 7 nodes', () => {
  const manyBars = hbarSpec({ accent: undefined, data: Array.from({ length: 13 }, (_, index) => ({ label: 'Runner ' + index, value: index, claim_id: 'C' + index, source_ids: ['S1'] })) })
  const manySeries = groupedSpec({ series: ['a', 'b', 'c', 'd'] })
  const manyNodes = flowSpec({ nodes: Array.from({ length: 8 }, (_, index) => ({ id: 'n' + index, label: 'N' + index })), edges: [], accent: undefined })

  assert.equal(firstError(manyBars).code, 'spec/cap')
  assert.equal(firstError(manySeries).code, 'spec/cap')
  assert.equal(firstError(manyNodes).code, 'spec/cap')
})

test('a grouped-bar datum without a series is refused', () => {
  const spec = groupedSpec()
  delete spec.data[0].series

  assert.equal(firstError(spec).path, 'data[0].series')
})

test('a table row with the wrong number of cells is refused', () => {
  const spec = tableSpec()
  spec.rows[0].cells.pop()
  const error = firstError(spec)

  assert.equal(error.code, 'table/cells')
  assert.equal(error.path, 'rows[0].cells')
})

test('a flow edge to an unknown node, or one that skips a node, is refused', () => {
  const unknown = flowSpec({ edges: [{ from: 'plan', to: 'publish' }] })
  const skipping = flowSpec({ edges: [{ from: 'plan', to: 'extract' }] })

  assert.equal(firstError(unknown).code, 'edge/unknown-node')
  assert.equal(firstError(skipping).code, 'edge/not-adjacent')
  assert.match(firstError(skipping).hint, /fan-out/)
})

test('a title over 90 characters, a bad id and a non-object spec are refused', () => {
  assert.equal(firstError(hbarSpec({ title: 'x'.repeat(91) })).code, 'spec/too-long')
  assert.equal(firstError(hbarSpec({ id: 'Runner Price' })).code, 'spec/id')
  assert.equal(firstError(null).code, 'spec/type')
})
