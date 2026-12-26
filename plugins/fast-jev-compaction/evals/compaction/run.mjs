#!/usr/bin/env node
// Replays each recorded compaction through production's compact() and production's askers (jevAsker, geminiAsker),
// recording every request body's hash, its status and the model the response names.
//
//   node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend typesafe --model jev-1.16.0 --dry-run
//   node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend gemini --model gemini-decision-2 --tag gd2-r1 --wording <module exporting wording>
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { geminiAsker, jevAsker } from '../../hooks/fast-jev.ts'
import { limiter, RETRYABLE_STATUSES } from '../../hooks/decision.ts'
import { compact } from '../../src/compact.ts'
import { geminiWording, jevWording } from '../../src/wordings.ts'
import { RESULT_HEAD_CHARS } from '../../src/state.ts'
import { readJsonl } from '../../../../scripts/decision-eval.mjs'

const MAX_ATTEMPTS = 4
const RATE_LIMITED = 429
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')

// Returns { <call id>: { call, result } } with both probabilities for every call outside the pinned messages.
export async function askCase(c, asker, wording) {
  const { decisions } = await compact(c.messages.map(withOutputs), asker, { wording })
  return Object.fromEntries(decisions.filter((d) => d.reason !== 'pinned').map((d) => [d.id, { call: d.keepCall, result: d.keepResult, ...(d.parts ? { parts: d.parts } : {}) }]))
}

// The data keeps each output's length and, in head sets, its redacted first characters; the rest is filler of the same length.
function withOutputs(message) {
  if (!message.toolResults) return message
  return { ...message, toolResults: message.toolResults.map(({ chars, head = '', ...result }) => ({ ...result, text: outputOf(head, chars) })) }
}

// A redacted head can be shorter than the output's start; spaces fill it, so no filler reaches the quoted head.
function outputOf(head, chars) {
  const shownChars = Math.min(chars, RESULT_HEAD_CHARS)
  const shown = head.slice(0, shownChars)
  return shown + ' '.repeat(shownChars - shown.length) + 'x'.repeat(chars - shownChars)
}

export async function run(args) {
  const all = readJsonl(args.data)
  const cases = args.limit ? all.slice(0, args.limit) : all
  const limit = limiter(args.concurrency)
  const send = args.dryRun ? dryFetch : liveFetch
  const key = args.dryRun ? 'dry-run' : apiKey(args.backend)
  const wording = args.wording ? (await import(path.resolve(args.wording))).wording : args.backend === 'gemini' ? geminiWording : jevWording

  const records = await Promise.all(
    cases.map(async (c) => {
      const requests = []
      const fetchFn = recordingFetch(send, limit, requests)
      const asker = args.backend === 'gemini' ? geminiAsker(fetchFn, key, args.model) : jevAsker(fetchFn, key, args.model)
      const found = await askCase(c, asker, wording).then(
        (answers) => ({ ok: true, answers }),
        (error) => ({ ok: false, error: String(error?.message ?? error) }),
      )
      return { id: c.id, backend: args.backend, requestedModel: args.model, models: [...new Set(requests.map((r) => r.model).filter(Boolean))], ...found, requests }
    }),
  )

  const failed = records.filter((r) => !r.ok)
  const models = [...new Set(records.flatMap((r) => r.models))]
  if (args.dryRun) {
    console.log(JSON.stringify(summary(records), null, 2))
    return records
  }
  const outDir = path.resolve(args.out, args.tag)
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'answers.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  const meta = { backend: args.backend, requestedModel: args.model, wording: args.wording ? path.relative(process.cwd(), path.resolve(args.wording)) : 'production', answeredBy: models, dataSha256: sha256(fs.readFileSync(args.data)), cases: cases.length, failed: failed.length, at: new Date().toISOString() }
  fs.writeFileSync(path.join(outDir, 'run.json'), JSON.stringify(meta, null, 2) + '\n')
  console.log(`${cases.length} cases, ${failed.length} failed, answered by ${models.join(', ') || 'unknown'} → ${path.relative(process.cwd(), outDir)}/answers.jsonl`)
  for (const r of failed.slice(0, 5)) console.log(`  ${r.id}: ${r.error}`)
  if (failed.length) process.exitCode = 1
  return records
}

// Production's askers make one attempt; the eval retries rate limits and server errors so a slow backend does not
// read as a failed case. Retrying re-sends the same body, so the recorded hash still is production's request.
function recordingFetch(send, limit, requests) {
  return async (url, init) => {
    const entry = { requestSha256: sha256(init.body), bodyChars: init.body.length, questions: Object.keys(JSON.parse(init.body).questions).length, attempts: [] }
    requests.push(entry)
    for (let attempt = 1; ; attempt++) {
      const started = Date.now()
      const res = await limit(() => send(url, init))
      entry.attempts.push({ status: res.status, ms: Date.now() - started })
      const retryable = res.status === RATE_LIMITED || RETRYABLE_STATUSES.includes(res.status)
      if (res.ok || !retryable || attempt === MAX_ATTEMPTS) {
        Object.assign(entry, { status: res.status, model: res.ok ? answeringModel(res.text) : null })
        return res
      }
      await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** (attempt - 1)))
    }
  }
}

function answeringModel(text) {
  try {
    const body = JSON.parse(text)
    return body.model ?? body.modelVersion ?? null
  } catch {
    return null
  }
}

async function liveFetch(url, init) {
  const res = await fetch(url, init)
  return { ok: res.ok, status: res.status, text: await res.text() }
}

// Answers locally, so a dry run builds every batch. Its answers mean nothing and are never saved.
async function dryFetch(_url, init) {
  const answers = Object.fromEntries(Object.keys(JSON.parse(init.body).questions).map((key) => [key, { noul: 0.5 }]))
  return { ok: true, status: 200, text: JSON.stringify({ model: 'dry-run', answers }) }
}

function apiKey(backend) {
  const { TYPESAFE_API_KEY, GEMINI_DECISIONS_API_KEY, GEMINI_API_KEY } = process.env
  const key = backend === 'typesafe' ? TYPESAFE_API_KEY : GEMINI_DECISIONS_API_KEY || GEMINI_API_KEY
  if (!key) throw new Error(`no key for ${backend} in the environment`)
  return key
}

function summary(records) {
  const requests = records.flatMap((r) => r.requests)
  return {
    cases: records.length,
    failed: records.filter((r) => !r.ok).map((r) => r.error),
    requests: requests.length,
    questions: requests.reduce((sum, r) => sum + r.questions, 0),
    largestBodyChars: Math.max(0, ...requests.map((r) => r.bodyChars)),
  }
}

function runArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      backend: { type: 'string', default: 'gemini' },
      model: { type: 'string' },
      tag: { type: 'string', default: new Date().toISOString().replace(/[:.]/g, '-') },
      limit: { type: 'string' },
      concurrency: { type: 'string', default: '4' },
      data: { type: 'string', default: path.join(import.meta.dirname, 'local/cases.jsonl') },
      out: { type: 'string', default: path.join(import.meta.dirname, 'local/models/answers') },
      'dry-run': { type: 'boolean', default: false },
      wording: { type: 'string' },
    },
  })
  if (!['typesafe', 'gemini'].includes(values.backend)) throw new Error('--backend must be typesafe or gemini')
  if (!values.model) throw new Error('--model is required, so every run names the model it asked for')
  return { ...values, dryRun: values['dry-run'], limit: Number(values.limit ?? 0), concurrency: Number(values.concurrency) }
}

if (process.argv[1] === import.meta.filename) await run(runArgs(process.argv.slice(2)))
