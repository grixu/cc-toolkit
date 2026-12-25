#!/usr/bin/env node
// Sends every labelled case through changeTypesRequest to Jev or Gemini Decision, records the answers, and prints how
// each threshold would narrow the cases.
//
//   node plugins/code-review/evals/change-types/run.mjs --backend typesafe --tag baseline
//   node plugins/code-review/evals/change-types/run.mjs --score plugins/code-review/evals/change-types/local/models/answers/baseline/answers.typesafe.jsonl
//   ... --model gemini-decision-2   # another model of the same backend
//   ... --prompts gd3               # this folder's prompts-gd3.mjs: gd<n> on --backend gemini, jv<n> on typesafe
//
// Keys: TYPESAFE_API_KEY, or GEMINI_DECISIONS_API_KEY / GEMINI_API_KEY. Output: local/models/answers/<tag>/ (--out),
// inside the folder `pnpm eval:data push` carries.
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { changeTypesRequest, typesOf } from '../../hooks/change-types.ts'
import { DecisionError, ask, limiter } from '../../hooks/decision.ts'
import { recordingFetch, useVariant } from './capture.mjs'
import { gemini } from '../../hooks/providers/gemini.ts'
import { typesafe } from '../../hooks/providers/typesafe.ts'
import { CASES } from './cases.mjs'

const HERE = import.meta.dirname
const NARROWING = ['tooling', 'migration', 'presentation-only']
const THRESHOLDS = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]

const { values: args } = parseArgs({
  options: {
    backend: { type: 'string', default: 'typesafe' },
    model: { type: 'string' },
    prompts: { type: 'string', default: 'current' },
    tag: { type: 'string', default: new Date().toISOString().replace(/[:.]/g, '-') },
    out: { type: 'string' },
    concurrency: { type: 'string', default: '4' },
    score: { type: 'string' },
  },
})

const records = args.score ? readRecords(args.score) : await runCases()
printSweep(records)

async function runCases() {
  if (!['typesafe', 'gemini'].includes(args.backend)) throw new Error('--backend must be typesafe or gemini')
  const keys = {
    typesafe: process.env.TYPESAFE_API_KEY ?? '',
    gemini: process.env.GEMINI_DECISIONS_API_KEY || process.env.GEMINI_API_KEY || '',
  }
  if (!keys[args.backend]) throw new Error(`no key for ${args.backend} in the environment`)
  const provider = args.backend === 'gemini' ? gemini(keys.gemini, { model: args.model }) : typesafe(keys.typesafe, { model: args.model })
  await useVariant(args.prompts, args.backend)
  const sleep = async ([, seconds]) => new Promise((resolve) => setTimeout(() => resolve({ code: 0 }), Number(seconds) * 1000))
  const limit = limiter(Number(args.concurrency))
  const records = await Promise.all(
    CASES.map(async (c) => {
      const changedFiles = CASES.filter((o) => o.id === c.id).map((o) => o.path)
      const calls = []
      const $ = { http: { fetch: recordingFetch(calls) }, process: { run: sleep } }
      const seen = () => calls.at(-1) ?? {}
      try {
        const { model, answers } = await ask($, provider, changeTypesRequest({ path: c.path, diff: c.diff, head: c.head, changedFiles }), limit)
        const { requestSha256, fetchMs, p } = seen()
        return { id: c.id, narrow: c.narrow, ok: true, model, answers, p, requestSha256, fetchMs, attempts: calls.length, backend: args.backend, prompts: args.prompts }
      } catch (e) {
        const error = e instanceof DecisionError ? `${e.kind}: ${e.message}` : String(e)
        return { id: c.id, narrow: c.narrow, ok: false, error, requestSha256: seen().requestSha256, backend: args.backend, prompts: args.prompts }
      }
    }),
  )
  const outDir = args.out ?? path.join(HERE, 'local/models/answers', args.tag)
  fs.mkdirSync(outDir, { recursive: true })
  const outFile = path.join(outDir, `answers.${args.backend}.jsonl`)
  fs.writeFileSync(outFile, records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  console.log(`${records.length} cases, ${records.filter((r) => !r.ok).length} failed → ${path.relative(process.cwd(), outFile)}`)
  return records
}

function readRecords(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
}

// A wrong exclusion takes a file from a lens that should read it; a missed narrowing only costs a scanner run.
function printSweep(records) {
  const ok = records.filter((r) => r.ok)
  const wanted = ok.reduce((n, r) => n + r.narrow.length, 0)
  console.log(`threshold  wrong-exclusions  narrowed/${wanted}`)
  for (const t of THRESHOLDS) {
    let wrong = 0
    let hit = 0
    const wrongIds = []
    for (const r of ok) {
      const got = typesOf(r.answers, t).filter((x) => NARROWING.includes(x))
      for (const x of got) {
        if (r.narrow.includes(x)) hit++
        else {
          wrong++
          wrongIds.push(`${r.id}:${x}`)
        }
      }
    }
    console.log(`${t.toFixed(2).padStart(9)}  ${String(wrong).padStart(16)}  ${String(hit).padStart(9)}  ${wrongIds.join(' ')}`)
  }
  for (const r of ok) {
    const p = Object.fromEntries(Object.entries(r.answers).map(([k, a]) => [k, Math.round(a.p * 100) / 100]))
    console.log(`  ${r.id.padEnd(20)} want=[${r.narrow.join(',')}] ${JSON.stringify(p)}`)
  }
  for (const r of records.filter((x) => !x.ok)) console.log(`  ${r.id} failed: ${r.error}`)
}
