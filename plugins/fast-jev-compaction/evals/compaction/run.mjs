#!/usr/bin/env node
// Replays each recorded compaction through production's compact() and keeps the answers about every call.
//
//   node plugins/fast-jev-compaction/evals/compaction/run.mjs --dry-run
//   node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend gemini --model gemini-decision-2 --prompts gd2 --tag gd2
import { toDecisionRequest } from '../../hooks/fast-jev.ts'
import * as client from '../../hooks/decision.ts'
import { gemini } from '../../hooks/providers/gemini.ts'
import { typesafe } from '../../hooks/providers/typesafe.ts'
import { compact } from '../../src/compact.ts'
import { runSuite } from '../../../../scripts/decision-eval.mjs'

// Returns { <call id>: { call, result } } with both probabilities for every call outside the pinned messages.
export async function askCase(c, ask) {
  const jevAsker = {
    async ask(state, questions) {
      const answers = await ask(toDecisionRequest(state, questions))
      return { answers: Object.fromEntries(Object.entries(answers).map(([key, a]) => [key, { noul: a.p }])) }
    },
  }
  const { decisions } = await compact(c.messages.map(withOutputs), jevAsker)
  return Object.fromEntries(decisions.filter((d) => d.reason !== 'pinned').map((d) => [d.id, { call: d.keepCall, result: d.keepResult }]))
}

// The data keeps only each output's length, which is all production tells the model about it.
function withOutputs(message) {
  if (!message.toolResults) return message
  return { ...message, toolResults: message.toolResults.map(({ chars, ...result }) => ({ ...result, text: 'x'.repeat(chars) })) }
}

if (process.argv[1] === import.meta.filename)
  await runSuite({ suite: 'compaction', here: import.meta.dirname, providers: { gemini, typesafe }, client, loadGd2: () => import('./prompts-gd2.mjs'), askCase })
