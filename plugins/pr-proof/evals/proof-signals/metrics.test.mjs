import assert from 'node:assert/strict'
import { test } from 'node:test'
import { score, unitsOf, verdict } from './metrics.mjs'
import { askCase } from './run.mjs'

const FACTS = ['appearance_changed', 'ui_flow_changed', 'endpoint_response_changed', 'command_output_changed', 'no_behavior_change']
const part = (over = {}) => Object.fromEntries(FACTS.map((fact) => [fact, { type: 'binary', p: over[fact] ?? 0 }]))
const pullRequest = ({ label, answers }) => ({
  session: 's1',
  split: 'dev',
  label: { screenshots: false, video: false, api: false, terminal: false, no_behavior_change: false, ...label },
  answers,
})
const unit = (over) => ({ needed: true, p: 0, noChange: 0, ...over })
const CURRENT = { suggestAt: 0.7, rejectAt: 0.3, suppressAt: 0.7 }

test('a kind shown by one part counts for the whole pull request', () => {
  const units = unitsOf([pullRequest({ answers: [part(), part({ endpoint_response_changed: 0.9 })] })])

  assert.equal(units.find((u) => u.kind === 'api').p, 0.9)
})

test('a kind without a label is left out', () => {
  const units = unitsOf([pullRequest({ label: { api: null }, answers: [part()] })])

  assert.deepEqual(units.map((u) => u.kind), ['screenshots', 'video', 'terminal'])
})

test('one part that changes behaviour keeps a docs-only part from suppressing the proof', () => {
  const [screenshots] = unitsOf([pullRequest({ answers: [part({ no_behavior_change: 0.95 }), part({ appearance_changed: 0.9, no_behavior_change: 0.1 })] })])

  assert.equal(verdict(screenshots, CURRENT), 'suggest')
})

test('a change without any behaviour change rejects every kind', () => {
  assert.equal(verdict(unit({ p: 0.9, noChange: 0.7 }), CURRENT), 'reject')
})

test('missed proof and unneeded suggestions are rated over different kinds', () => {
  const units = [
    unit({ needed: true, p: 0.1 }),
    unit({ needed: true, p: 0.9 }),
    unit({ needed: false, p: 0.8 }),
    unit({ needed: false, p: 0.5 }),
    unit({ needed: false, p: 0.1 }),
    unit({ needed: false, p: 0.2 }),
  ]

  const s = score(units, CURRENT)

  assert.equal(s.costly, 1 / 2)
  assert.equal(s.falseSuggestions, 1 / 4)
  assert.equal(s.uncertain, 1 / 6)
})

test('a part the model finds too long is asked again in halves', async () => {
  const file = (name) => `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -1 +1 @@\n-old\n+${'new '.repeat(40)}`
  const whole = { files: ['a.ts', 'b.ts'], diff: [file('a.ts'), file('b.ts')].join('\n') }
  const tooLong = Object.assign(new Error('too long'), { kind: 'too_long' })
  const ask = async ({ input }) => {
    if (input.files.length > 1) throw tooLong
    return part({ command_output_changed: input.files[0] === 'b.ts' ? 0.9 : 0 })
  }

  const answers = await askCase({ context: { diffstat: '' }, parts: [whole] }, ask)

  assert.deepEqual(answers.map((a) => a.command_output_changed.p), [0, 0.9])
})
