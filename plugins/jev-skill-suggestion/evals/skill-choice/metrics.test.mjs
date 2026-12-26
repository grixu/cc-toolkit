import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { catalogues, isCircular } from './cases.mjs'
import { CURRENT, score, suggested } from './metrics.mjs'

const prompt = ({ label = [], gate = 0.8, winner = 'deploy', fits = 0.9 } = {}) => ({
  label,
  answers: {
    wide: { ranked: [{ name: 'deploy', probability: 0.6 }, { name: 'review', probability: 0.4 }], gate, gateValues: {} },
    rerank: { winner, confidence: 0.9, fits: { deploy: winner === 'deploy' ? fits : 0, review: winner === 'review' ? fits : 0 } },
    candidates: ['deploy', 'review'],
  },
})

test('a prompt under the gate gets no suggestion, though its shortlist was answered', () => {
  assert.equal(suggested(prompt({ gate: 0.2 }), CURRENT), null)
  assert.equal(suggested(prompt({ gate: 0.2 }), { ...CURRENT, gateThreshold: 0.1 }), 'deploy')
})

test('a shortlist in which nothing fits gets no suggestion', () => {
  assert.equal(suggested(prompt({ fits: 0.1 }), CURRENT), null)
})

test('a wrong skill is counted apart from a missing one', () => {
  const cases = [
    prompt({ label: ['deploy'] }),
    prompt({ label: ['review'] }),
    prompt({ label: ['review'], gate: 0 }),
    prompt({ label: [] }),
    prompt({ label: [], gate: 0 }),
  ]

  const s = score(cases, CURRENT)

  assert.equal(s.costly, 2 / 5)
  assert.equal(s.needless, 1 / 2)
  assert.deepEqual([s.right, s.wrongSkill, s.cheap], [1 / 3, 1 / 3, 1 / 3])
})

test('a skill loaded because the plugin named it is circular, and one the user typed is not', () => {
  const c = { label: ['kit:open'], plugin_suggested: 'kit' }

  assert.equal(isCircular({ ...c, label_source: 'assistant_loaded' }), true)
  assert.equal(isCircular({ ...c, label_source: 'user_named' }), false)
  assert.equal(isCircular({ ...c, label_source: 'assistant_loaded', plugin_suggested: 'other' }), false)
})

test('a catalogue is read back with its skills in order', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-choice-'))
  fs.writeFileSync(path.join(dir, 'skills.json'), JSON.stringify({ a: { name: 'deploy' }, b: { name: 'review' } }))
  fs.writeFileSync(path.join(dir, 'catalogs.json'), JSON.stringify({ all: ['b', 'a'] }))

  const skills = catalogues(dir)('all')

  assert.deepEqual(skills.map((s) => s.name), ['review', 'deploy'])
})
