// What the decision-model eval suites share: the runner's flags, one asker for live and dry runs, and intervals
// resampled by session.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadPrompts } from './decision-prompt-version.mjs'

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')
export const readJsonl = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))

// `providers` maps a backend name to (key, { model }) => DecisionProvider; `client` is the plugin's own decision.ts.
export async function runSuite({ suite, here, providers, client, askCase, argv = process.argv.slice(2) }) {
  const args = runnerArgs(argv, path.join(here, 'local/cases.jsonl'))
  const prompts = await loadPrompts(args, here)
  const provider = providers[args.backend](apiKey(args), { model: args.model })
  const limit = client.limiter(args.concurrency)
  const host = args['dry-run'] ? dryHost : liveHost

  const all = readJsonl(args.data)
  const cases = args.limit ? all.slice(0, args.limit) : all
  const records = await Promise.all(
    cases.map(async (c) => {
      const requests = []
      const ask = asker({ provider, prompts, client, limit, host, requests })
      const found = await askCase(c, ask, { backend: args.backend, dataDir: path.dirname(args.data) }).then(
        (answers) => ({ ok: true, answers }),
        (error) => ({ ok: false, error: String(error?.message ?? error) }),
      )
      return { id: c.id, backend: args.backend, model: provider.model, prompts: args.prompts, ...found, requests }
    }),
  )

  if (args['dry-run']) return console.log(JSON.stringify(sizes(records), null, 2))
  const outDir = args.out ? path.resolve(args.out, args.tag) : path.join(here, '../.results', suite, args.tag)
  save(outDir, records, { backend: args.backend, model: provider.model, prompts: args.prompts, dataSha256: sha256(fs.readFileSync(args.data)), cases: cases.length, at: new Date().toISOString() })
  console.log(`${cases.length} cases, ${records.filter((r) => !r.ok).length} failed → ${path.relative(process.cwd(), outDir)}/answers.jsonl`)
}

export function runnerArgs(argv, dataFile) {
  const { values } = parseArgs({
    args: argv,
    options: {
      backend: { type: 'string', default: 'gemini' },
      model: { type: 'string' },
      prompts: { type: 'string', default: 'current' },
      tag: { type: 'string', default: new Date().toISOString().replace(/[:.]/g, '-') },
      limit: { type: 'string' },
      concurrency: { type: 'string', default: '4' },
      data: { type: 'string', default: dataFile },
      out: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
  })
  if (!['typesafe', 'gemini'].includes(values.backend)) throw new Error('--backend must be typesafe or gemini')
  return { ...values, limit: Number(values.limit ?? 0), concurrency: Number(values.concurrency) }
}

function apiKey(args) {
  if (args['dry-run']) return 'dry-run'
  const { TYPESAFE_API_KEY, GEMINI_DECISIONS_API_KEY, GEMINI_API_KEY } = process.env
  const key = args.backend === 'typesafe' ? TYPESAFE_API_KEY : GEMINI_DECISIONS_API_KEY || GEMINI_API_KEY
  if (!key) throw new Error(`no key for ${args.backend} in the environment`)
  return key
}

// Asks production's request in the chosen wording and returns the answers as the plugin's policy expects them.
export function asker({ provider, prompts, client, limit, host, requests = [] }) {
  return async (production) => {
    const request = prompts.apply(production)
    // Hashes what client.ask sends; ask gets the unresolved request, so it can turn flipped answers back.
    const body = provider.encode(client.forProvider(request, provider.name)).init.body
    const entry = { requestSha256: sha256(body), bodyChars: body.length, questions: Object.keys(request.questions).length }
    requests.push(entry)
    const started = Date.now()
    const fetchMs = []
    const response = await client.ask(timedHost(host, fetchMs), provider, request, limit)
    Object.assign(entry, { model: response.model, ms: Date.now() - started, fetchMs, ...(response.usage ? { usage: response.usage } : {}) })
    const answers = prompts.restoreAnswers(response.answers)
    const missing = Object.keys(production.questions).filter((key) => !(key in answers))
    if (missing.length) throw new Error(`no answer to ${missing.slice(0, 3).join(', ')}`)
    return answers
  }
}

// The limiter queues inside client.ask, so only the fetch itself measures what the backend took; retries add entries.
function timedHost(host, fetchMs) {
  return {
    ...host,
    http: {
      fetch: async (url, init) => {
        const started = Date.now()
        const res = await host.http.fetch(url, init)
        fetchMs.push(Date.now() - started)
        return res
      },
    },
  }
}

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, Number(seconds) * 1000))

const liveHost = {
  http: {
    fetch: async (url, init) => {
      const res = await fetch(url, init)
      return { ok: res.ok, status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() }
    },
  },
  process: { run: async ([, seconds]) => sleep(seconds) },
}

// Answers locally, so a dry run builds the follow-up requests too. Its answers mean nothing and are never saved.
export const dryHost = {
  http: { fetch: async (_url, init) => ({ ok: true, status: 200, headers: {}, text: JSON.stringify({ answers: dryAnswers(JSON.parse(init.body).questions) }) }) },
  process: { run: async () => {} },
}

function dryAnswers(questions) {
  return Object.fromEntries(
    Object.entries(questions).map(([key, q]) => {
      if (q.type !== 'choice') return [key, { noul: 0.5 }]
      const options = Object.keys(q.criteria)
      return [key, { choice: options[0], probabilities: Object.fromEntries(options.map((o) => [o, 1 / options.length])) }]
    }),
  )
}

function sizes(records) {
  const requests = records.flatMap((r) => r.requests)
  const total = (field) => requests.reduce((sum, r) => sum + r[field], 0)
  return {
    cases: records.length,
    failed: records.filter((r) => !r.ok).map((r) => r.error),
    requests: requests.length,
    questions: total('questions'),
    bodyChars: total('bodyChars'),
    largestBodyChars: Math.max(0, ...requests.map((r) => r.bodyChars)),
  }
}

function save(outDir, records, run) {
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'answers.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  fs.writeFileSync(path.join(outDir, 'run.json'), JSON.stringify(run, null, 2) + '\n')
}

// Pairs each answered case with its label. A failed case stays out of every rate and is counted apart.
export function joinAnswers(cases, records) {
  const byId = new Map(cases.map((c) => [c.id, c]))
  const known = records.filter((r) => byId.has(r.id))
  return {
    answered: known.filter((r) => r.ok).map((r) => ({ ...byId.get(r.id), answers: r.answers })),
    failed: known.length - known.filter((r) => r.ok).length,
  }
}

export function metricsArgs(argv, dataFile) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      data: { type: 'string', default: dataFile },
      'high-confidence': { type: 'boolean', default: false },
      'max-costly': { type: 'string' },
      rounds: { type: 'string', default: '2000' },
    },
  })
  if (positionals.length !== 1) throw new Error('usage: metrics.mjs <answers.jsonl> [--high-confidence] [--max-costly 0.1]')
  return { ...values, answers: positionals[0], rounds: Number(values.rounds), maxCostly: values['max-costly'] === undefined ? undefined : Number(values['max-costly']) }
}

// Units of one session are not independent, so whole sessions are drawn.
export function interval(units, statistic, rounds = 2000) {
  const sessions = [...Map.groupBy(units, (u) => u.session).values()]
  if (sessions.length < 2) return null
  const random = seeded(7)
  const values = Array.from({ length: rounds }, () => statistic(sessions.map(() => sessions[Math.floor(random() * sessions.length)]).flat()))
    .filter((v) => v !== null)
    .sort((a, b) => a - b)
  return values.length ? [values[Math.floor(values.length * 0.025)], values[Math.floor(values.length * 0.975)]] : null
}

function seeded(seed) {
  let state = seed
  return () => (state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
}

// The cutoff with the fewest cheap errors whose costly-error rate stays within the cap; the first one wins a tie.
export function tune(units, grid, score, maxCostly) {
  return grid.reduce((best, cutoff) => {
    const s = score(units, cutoff)
    if ((s.costly ?? 0) > maxCostly + 1e-9) return best
    return !best || s.cheap < best.s.cheap - 1e-9 ? { cutoff, s } : best
  }, null)?.cutoff
}

export function auc(positives, negatives) {
  if (!positives.length || !negatives.length) return null
  const wins = positives.flatMap((p) => negatives.map((n) => (p > n ? 1 : p === n ? 0.5 : 0)))
  return wins.reduce((a, b) => a + b, 0) / wins.length
}

export const share = (part, whole) => (whole ? part / whole : null)
export const percent = (x) => (x === null || x === undefined ? '—' : `${(100 * x).toFixed(1)}%`)
export const withInterval = (value, range) => percent(value) + (range ? ` (${percent(range[0])} – ${percent(range[1])})` : '')

export function printTable(header, rows) {
  console.log(`\n| ${header.join(' | ')} |\n|${header.map(() => '---').join('|')}|`)
  for (const row of rows) console.log(`| ${row.join(' | ')} |`)
}
