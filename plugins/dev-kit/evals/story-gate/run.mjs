#!/usr/bin/env node
// Asks Jev or Gemini Decision the story gate's facts for every PR in local/states.jsonl and records the answers.
//
//   node plugins/dev-kit/evals/story-gate/run.mjs --backend typesafe --tag baseline
//   ... --model gemini-decision-2   # another model of the same backend than the one story_signals pins
//   ... --prompts gd3               # this folder's prompts-gd3.mjs: gd<n> on --backend gemini, jv<n> on typesafe
//
// Keys: TYPESAFE_API_KEY, or GEMINI_DECISIONS_API_KEY / GEMINI_API_KEY. Output: evals/.results/story-gate/<tag>/.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { DecisionError, ask, forProvider, limiter } from '../../hooks/decision.ts'
import { gemini } from '../../hooks/providers/gemini.ts'
import { typesafe } from '../../hooks/providers/typesafe.ts'
import { STORY_MODELS, aggregateFacts, missingFact, storyRequest } from '../../hooks/story.ts'
import { loadPrompts } from '../../../../scripts/decision-prompt-version.mjs'

const HERE = import.meta.dirname

const { values: args } = parseArgs({
  options: {
    backend: { type: 'string', default: 'typesafe' },
    model: { type: 'string' },
    prompts: { type: 'string', default: 'current' },
    data: { type: 'string', default: path.join(HERE, 'local/states.jsonl') },
    tag: { type: 'string', default: new Date().toISOString().replace(/[:.]/g, '-') },
    concurrency: { type: 'string', default: '4' },
  },
})

if (!['typesafe', 'gemini'].includes(args.backend)) throw new Error('--backend must be typesafe or gemini')
const keys = {
  typesafe: process.env.TYPESAFE_API_KEY ?? '',
  gemini: process.env.GEMINI_DECISIONS_API_KEY || process.env.GEMINI_API_KEY || '',
}
if (!keys[args.backend]) throw new Error(`no key for ${args.backend} in the environment`)
const model = args.model ?? STORY_MODELS[args.backend]
const provider = args.backend === 'gemini' ? gemini(keys.gemini, { model }) : typesafe(keys.typesafe, { model })
const { apply, restoreAnswers } = await loadPrompts(args, import.meta.dirname)

const $ = {
  http: {
    fetch: async (url, init) => {
      const res = await fetch(url, init)
      return { ok: res.ok, status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() }
    },
  },
  process: { run: async ([, seconds]) => new Promise((resolve) => setTimeout(() => resolve({ code: 0 }), Number(seconds) * 1000)) },
}

const prs = fs.readFileSync(args.data, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
const outDir = path.join(HERE, '../.results/story-gate', args.tag)
fs.mkdirSync(outDir, { recursive: true })
const outFile = path.join(outDir, `answers.${args.backend}.jsonl`)
const limit = limiter(Number(args.concurrency))
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')
// The request production sends this backend, its variant included; --prompts rewords it further.
const productionRequest = (input) => forProvider(storyRequest(input), args.backend)

let failed = 0
const records = await Promise.all(
  prs.map(async (pr) => {
    if (pr.tooLarge) return { id: pr.id, ok: true, tooLarge: true }
    const started = Date.now()
    try {
      const parts = await Promise.all(
        pr.states.map(async (input) => {
          const request = apply(productionRequest(input))
          const response = await ask($, provider, request, limit)
          const answers = restoreAnswers(response.answers)
          const missing = missingFact(answers)
          if (missing) throw new Error(`no answer for ${missing}`)
          return { model: response.model, answers, requestSha256: sha256(provider.encode(request).init.body) }
        }),
      )
      return { id: pr.id, ok: true, model: parts[0].model, facts: aggregateFacts(parts.map((p) => p.answers)), parts, ms: Date.now() - started }
    } catch (e) {
      failed++
      return { id: pr.id, ok: false, error: e instanceof DecisionError ? `${e.kind}: ${e.message}` : String(e) }
    }
  }),
)
fs.writeFileSync(outFile, records.map((r) => JSON.stringify({ ...r, backend: args.backend, prompts: args.prompts })).join('\n') + '\n')
fs.writeFileSync(
  path.join(outDir, `run.${args.backend}.json`),
  JSON.stringify({ backend: args.backend, model: provider.model, prompts: args.prompts, data: path.basename(args.data), prs: prs.length, failed, at: new Date().toISOString(), questions: apply(productionRequest({})).questions }, null, 2) + '\n',
)
console.log(`${prs.length} PRs, ${failed} failed → ${path.relative(process.cwd(), outFile)}`)
