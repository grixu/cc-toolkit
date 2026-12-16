#!/usr/bin/env node
// Asks production's five facts about every part of each recorded diff.
//
//   node plugins/pr-proof/evals/proof-signals/run.mjs --dry-run
//   node plugins/pr-proof/evals/proof-signals/run.mjs --backend gemini --model gemini-decision-2 --prompts gd2 --tag gd2
import * as client from '../../hooks/decision.ts'
import { halve } from '../../hooks/jev.ts'
import { gemini } from '../../hooks/providers/gemini.ts'
import { typesafe } from '../../hooks/providers/typesafe.ts'
import { factQuestions, partState } from '../../hooks/signals.ts'
import { runSuite } from '../../../../scripts/decision-eval.mjs'

const MAX_SPLIT_DEPTH = 3

export async function askCase(c, ask) {
  const parts = await Promise.all(c.parts.map((part) => askPart(part, c.context, ask, 0)))
  return parts.flat()
}

// Production halves a part the model finds too long, up to the same depth.
async function askPart(part, context, ask, depth) {
  try {
    return [await ask({ input: partState(part, context), questions: factQuestions() })]
  } catch (error) {
    if (error?.kind !== 'too_long' || depth >= MAX_SPLIT_DEPTH) throw error
    const halves = halve(part).parts
    if (!halves.some((half) => half.diff.length < part.diff.length)) throw error
    return (await Promise.all(halves.map((half) => askPart(half, context, ask, depth + 1)))).flat()
  }
}

if (process.argv[1] === import.meta.filename)
  await runSuite({ suite: 'proof-signals', here: import.meta.dirname, providers: { gemini, typesafe }, client, loadGd2: () => import('./prompts-gd2.mjs'), askCase })
