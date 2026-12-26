import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { effortScore, score } from './metrics.mjs'
import { askCase } from './run.mjs'

const task = ({ chosen, picked, effort = null, pickedEffort }) => ({ label: { tier: chosen, effort }, answers: { tier: picked, effort: pickedEffort } })

function dataDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'model-choice-'))
  const models = [
    { id: 'openai/big', hidden: false, efforts: ['low', 'high'], defaultEffort: 'high' },
    { id: 'openai/small', hidden: false, efforts: ['low', 'medium'], defaultEffort: 'low' },
  ]
  const config = { tiers: { high: 'openai/big', low: 'openai/small' }, exclude: [] }
  fs.writeFileSync(path.join(dir, 'palettes.json'), JSON.stringify([{ palette: { provider: 'openai', models }, config }]))
  return dir
}

test('a weaker tier than the user chose is costly and a stronger one is cheap', () => {
  const cases = [
    task({ chosen: 'high', picked: 'low' }),
    task({ chosen: 'low', picked: 'medium' }),
    task({ chosen: 'medium', picked: 'medium' }),
    task({ chosen: 'high', picked: 'high' }),
  ]

  assert.deepEqual(score(cases), { costly: 1 / 4, cheap: 1 / 4, right: 1 / 2 })
})

test('effort is scored only where the user chose one', () => {
  const cases = [task({ effort: 'high', pickedEffort: 'medium' }), task({ effort: 'medium', pickedEffort: 'medium' }), task({ pickedEffort: 'low' })]

  assert.deepEqual(effortScore(cases), { cases: 2, right: 1 / 2, lower: 1 / 2, higher: 0 })
})

test('the effort is asked for the model of the picked tier', async () => {
  const ask = async ({ input }) => {
    const choice = input.model === undefined ? 'low' : 'medium'
    return { choice: { type: 'choice', choice, probabilities: { [choice]: 1 } } }
  }

  const answers = await askCase({ task: 'Rename a variable' }, ask, { backend: 'typesafe', dataDir: dataDir() })

  assert.deepEqual(answers, { tier: 'low', probabilities: { low: 1 }, model: 'openai/small', effort: 'medium' })
})

test('a failed request fails the case rather than falling back to another model', async () => {
  const ask = async () => {
    throw new Error('rate limit')
  }

  await assert.rejects(askCase({ task: 'Rename a variable' }, ask, { backend: 'typesafe', dataDir: dataDir() }), /rate limit/)
})

for (const backend of ['typesafe', 'gemini'])
  test(`${backend} is asked the task and the options production sends it`, async () => {
    const asked = []
    const pickFirst = async (request) => {
      asked.push(request)
      const [choice] = Object.keys(request.questions.choice.options)
      return { choice: { type: 'choice', choice, probabilities: { [choice]: 1 } } }
    }

    await askCase({ task: 'Rename a variable' }, pickFirst, { backend, dataDir: dataDir() })

    assert.deepEqual(asked.map((request) => [request.input, Object.keys(request.questions.choice.options)]), [
      [{ task: 'Rename a variable' }, ['high', 'low']],
      [{ task: 'Rename a variable', model: 'openai/big' }, ['low', 'high']],
    ])
  })
