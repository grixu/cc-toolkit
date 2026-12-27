import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseReport, recoverReport } from '../lib/report-json.mjs'

test('a report that parses is returned as it is, escaped quotation marks included', () => {
  const text = '{"body": "<data value=\\"0.006\\" data-claim=\\"C1\\">$0.006</data>"}'

  assert.deepEqual(parseReport(text), { report: { body: '<data value="0.006" data-claim="C1">$0.006</data>' } })
  assert.equal(recoverReport(text), null)
})

test('every bare quotation mark is located by line and column, not only the first the parser stops at', () => {
  const text = '{\n  "a": "the "independent person" [29]",\n  "b": "a "second" pair"\n}'

  const { defects } = parseReport(text)

  assert.deepEqual(defects.map(({ line, column }) => [line, column]), [[2, 13], [2, 32], [3, 11], [3, 18]])
  assert.match(defects[0].excerpt, /the "independent person" \[29\]/)
})

test('recovery escapes the bare marks and keeps each string whole', () => {
  const text = '{"a": "the "independent person" [29]", "points": ["calls it a "cut", effective now", "plain"]}'

  const { report } = recoverReport(text)

  assert.deepEqual(report, { a: 'the "independent person" [29]', points: ['calls it a "cut", effective now', 'plain'] })
})

test('a bare mark before a colon or a comma does not end a value when no key follows', () => {
  const text = '{"body": "filed under "Billing": a change, the "new", "old" and "other" prices", "next": 1}'

  const { report } = recoverReport(text)

  assert.deepEqual(report, { body: 'filed under "Billing": a change, the "new", "old" and "other" prices', next: 1 })
})

test('a line break typed inside a string is escaped', () => {
  const { report } = recoverReport('{"body": "<p>one</p>\n<p>two</p>"}')

  assert.deepEqual(report, { body: '<p>one</p>\n<p>two</p>' })
})

test('text cut off before its end cannot be recovered, and the defect is at the place the parser names', () => {
  const text = '{"title": "Runner prices", "answer": {"bottomLine": "A runner costs'

  assert.equal(recoverReport(text), null)
  assert.deepEqual(parseReport(text).defects.map(({ line }) => line), [1])
})
