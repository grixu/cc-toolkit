#!/usr/bin/env node
// Runs production's choose() on each recorded task, which asks for a tier and then for the effort on that tier's model.
//
//   node plugins/collegium/evals/model-choice/run.mjs --dry-run
//   node plugins/collegium/evals/model-choice/run.mjs --backend gemini --model gemini-decision-2 --prompts gd2 --tag gd2
import fs from 'node:fs'
import path from 'node:path'
import { choose } from '../../hooks/choose.ts'
import * as client from '../../hooks/decision.ts'
import { gemini } from '../../hooks/providers/gemini.ts'
import { typesafe } from '../../hooks/providers/typesafe.ts'
import { runSuite } from '../../../../scripts/decision-eval.mjs'

// Production picks its wording by backend, so the host holds only the key of the backend under test.
const BACKENDS = {
  typesafe: { key: 'TYPESAFE_API_KEY', input: (body) => body.state },
  gemini: { key: 'GEMINI_DECISIONS_API_KEY', input: (body) => JSON.parse(body.input) },
}

// choose() builds its own provider and prompts from the environment, so it talks to a host that hands each question
// to the eval's asker instead of the network.
export async function askCase(c, ask, { backend, dataDir }) {
  const asked = []
  let failure
  const host = {
    env: { get: async (name) => (name === BACKENDS[backend].key ? 'unused' : '') },
    http: {
      fetch: async (_url, init) => {
        const body = JSON.parse(init.body)
        const { instructions, criteria } = body.questions.choice
        try {
          const { choice } = await ask({ input: BACKENDS[backend].input(body), questions: { choice: { type: 'choice', instructions, options: criteria } } })
          asked.push(choice)
          return { ok: true, status: 200, headers: {}, text: JSON.stringify({ answers: { choice } }) }
        } catch (error) {
          failure = error
          throw error
        }
      },
    },
    // choose() falls back to Haiku after a failure, which would hide it.
    model: { complete: async () => ({ isAnswered: false }) },
  }
  const picked = await choose(host, { palettes: JSON.parse(fs.readFileSync(path.join(dataDir, 'palettes.json'), 'utf8')), backend, task: c.task })
  if (failure) throw failure
  const [tier] = asked
  return { tier: tier.choice, probabilities: tier.probabilities, model: picked.model, effort: picked.effort }
}

if (process.argv[1] === import.meta.filename)
  await runSuite({ suite: 'model-choice', here: import.meta.dirname, providers: { gemini, typesafe }, client, askCase })
