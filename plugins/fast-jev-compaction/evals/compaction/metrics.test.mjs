import assert from 'node:assert/strict'
import { test } from 'node:test'
import { action, score, unitsOf } from './metrics.mjs'
import { askCase } from './run.mjs'

const unit = (over) => ({ call: 't1', tool: 'Read', outcome: 'used', call_used: true, weight: 1, keepCall: 1, keepResult: 0, ...over })
const cutoffs = (over) => ({ result: 0.5, readOffset: 0, call: 0, ...over })

test('dropping an output the session used is costly and keeping an unused one is cheap', () => {
  const units = [unit({ outcome: 'used', keepResult: 0.4 }), unit({ outcome: 'refetched', keepResult: 0.6 }), unit({ outcome: 'unused', call_used: false, keepResult: 0.6 })]

  const s = score(units, cutoffs())

  assert.deepEqual([s.costly, s.lostUsed, s.lostRefetched, s.cheap], [0.5, 1, 0, 1])
})

test('each call counts as often as its kind occurs in real sessions', () => {
  const units = [unit({ outcome: 'used', keepResult: 0, weight: 3 }), unit({ outcome: 'used', keepResult: 1, weight: 1 })]

  assert.equal(score(units, cutoffs()).costly, 0.75)
})

test('an output too short to be cut does not count as dropped', () => {
  const units = [unit({ outcome: null, keepResult: 0 }), unit({ outcome: 'used', keepResult: 1 })]

  assert.equal(score(units, cutoffs()).costly, 0)
})

test('a Read output is kept below the cutoff by the Read offset', () => {
  assert.equal(action(unit({ tool: 'Read', keepResult: 0.45 }), cutoffs({ readOffset: 0.1 })), 'keep')
})

test('the Read offset leaves other tools at the plain cutoff', () => {
  assert.equal(action(unit({ tool: 'Bash', keepResult: 0.45 }), cutoffs({ readOffset: 0.1 })), 'drop_result')
})

test('a call stays even when its output goes', () => {
  assert.equal(action(unit({ keepResult: 0 }), cutoffs()), 'drop_result')
})

test('a recorded compaction is asked about every call outside the pinned messages', async () => {
  const call = (id, input) => [
    { role: 'assistant', text: '', toolUses: [{ tool_use_id: id, tool: 'Read', input }] },
    { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: id, chars: 900, isError: false }] },
  ]
  const messages = [{ role: 'user', text: 'Fix the bug', toolUses: [] }, ...['a', 'b', 'c', 'd', 'e'].flatMap((id) => call(id, { file_path: id + '.ts' }))]
  const notes = []
  const asker = {
    async ask(state, questions) {
      notes.push(JSON.stringify(state).includes('900 chars (omitted)'))
      return { answers: Object.fromEntries(Object.keys(questions).map((key) => [key, { noul: key === 'result_t1' ? 0.9 : 0.2 }])) }
    },
  }

  const answers = await askCase({ messages, labels: [] }, asker)

  assert.deepEqual(answers, { t1: { call: 0.2, result: 0.9 }, t2: { call: 0.2, result: 0.2 } })
  assert.deepEqual(notes, [true])
  assert.equal(unitsOf([{ session: 's', split: 'dev', answers, labels: [unit({})] }])[0].keepResult, 0.9)
})
