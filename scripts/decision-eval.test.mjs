import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { test } from 'node:test'
import * as client from '../plugins/pr-proof/hooks/decision.ts'
import { gemini } from '../plugins/pr-proof/hooks/providers/gemini.ts'
import { asker, auc, interval, joinAnswers, runnerArgs, tune } from './decision-eval.mjs'
import { binary, loadPrompts, promptVersion } from './decision-prompt-version.mjs'

const request = { input: { diff: '+x' }, questions: { changes: { type: 'binary', instructions: 'It changes.' } } }
const worded = { ...request, variants: { gemini: { questions: { changes: binary('Is it unchanged?', 'Same.', 'Different.') }, flipped: ['changes'] } } }
const answering = (answers) => ({ http: { fetch: async () => ({ ok: true, status: 200, headers: {}, text: JSON.stringify({ answers }) }) } })
const recording = (sent, answers) => ({ http: { fetch: async (url, init) => (sent.push(init.body), answering(answers).http.fetch(url, init)) } })
const asking = (over) => asker({ provider: gemini('key', { model: 'gemini-decision-1' }), client, limit: client.limiter(1), ...over })

test('a question asked the other way round comes back in the production direction', async () => {
  const prompts = promptVersion({ questions: { changes: binary('Is it unchanged?', 'Same.', 'Different.') }, flipped: ['changes'] })

  const answers = await asking({ prompts, host: answering({ changes: { noul: 0.25 } }) })(request)

  assert.equal(answers.changes.p, 0.75)
})

test('each request records the model that answered and the hash of what was sent', async () => {
  const prompts = await loadPrompts({ prompts: 'current', backend: 'gemini' })
  const requests = []
  const sent = []

  await asking({ prompts, host: recording(sent, { changes: { noul: 0.25 } }), requests })(worded)

  assert.equal(requests[0].model, 'gemini-decision-1')
  assert.equal(requests[0].requestSha256, crypto.createHash('sha256').update(sent[0]).digest('hex'))
  assert.equal(requests[0].bodyChars, sent[0].length)
})

test("a question a backend's variant asks the other way round comes back in the production direction", async () => {
  const prompts = await loadPrompts({ prompts: 'current', backend: 'gemini' })

  const answers = await asking({ prompts, host: answering({ changes: { noul: 0.25 } }) })(worded)

  assert.equal(answers.changes.p, 0.75)
})

test('a missing answer fails the case', async () => {
  const prompts = await loadPrompts({ prompts: 'current', backend: 'gemini' })

  await assert.rejects(asking({ prompts, host: answering({}) })(request), /no answer to changes/)
})

test('a model can be chosen for either backend', () => {
  assert.equal(runnerArgs(['--backend', 'typesafe', '--model', 'jev-1.16.0'], 'cases.jsonl').model, 'jev-1.16.0')
})

test('the tuned cutoff has the fewest cheap errors within the cap on costly ones', () => {
  const scores = { 0.5: { costly: 0.1, cheap: 0.4 }, 0.3: { costly: 0.1, cheap: 0.2 }, 0.1: { costly: 0.3, cheap: 0 } }
  const score = (_units, cutoff) => scores[cutoff]

  assert.equal(tune([], [0.5, 0.3, 0.1], score, 0.1), 0.3)
  assert.equal(tune([], [0.5, 0.3, 0.1], score, 0.05), undefined)
})

test('an interval over one session is not reported', () => {
  const mean = (units) => units.reduce((sum, u) => sum + u.v, 0) / units.length

  assert.equal(interval([{ session: 'a', v: 0 }, { session: 'a', v: 1 }], mean), null)
  assert.deepEqual(interval([{ session: 'a', v: 1 }, { session: 'b', v: 1 }], mean, 50), [1, 1])
})

test('failed and unlabelled answers are kept out of the score', () => {
  const cases = [{ id: 'a' }, { id: 'b' }]
  const records = [{ id: 'a', ok: true, answers: 1 }, { id: 'b', ok: false, error: 'x' }, { id: 'gone', ok: true, answers: 2 }]

  assert.deepEqual(joinAnswers(cases, records), { answered: [{ id: 'a', answers: 1 }], failed: 1 })
})

test('equal scores count half towards the AUC', () => {
  assert.equal(auc([0.9, 0.5], [0.5, 0.1]), 0.875)
})
