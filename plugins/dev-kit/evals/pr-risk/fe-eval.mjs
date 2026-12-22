#!/usr/bin/env node
// Scores the production factor scorer (hooks/factors.ts) on a frozen, labelled cohort pulled from R2 (data.mjs).
//
//   node plugins/dev-kit/evals/pr-risk/fe-eval.mjs --replay            # recorded Jev answers; proves the port
//   node plugins/dev-kit/evals/pr-risk/fe-eval.mjs --live --limit 20   # the same states sent to Jev now
//   ... --data <dir>       # a pulled set, default evals/pr-risk/local/data/v8
//   ... --model <name>     # live only; default: the model the backend's adapter names
//   ... --backend gemini   # live only; asks Gemini Decision (GEMINI_DECISIONS_API_KEY or GEMINI_API_KEY) instead of Jev
//   ... --base <file>      # live and answers; pair against this saved run instead of the recorded answers
//   ... --prompts gd3      # live only; this folder's prompts-gd3.mjs (any gd<n>), with --backend gemini
//   node plugins/dev-kit/evals/pr-risk/fe-eval.mjs --answers <file> [--base <file>]   # score saved live answers offline
//
// --replay fails unless every factor state and request body production builds equals the frozen ones byte for byte,
// and the cost equals the cohort's recorded baseline. --live measures drift of Jev and of the questions against the
// recorded answers, with cost and latency, and saves its answers to local/answers/ so --answers can score and pair
// them later without asking again. A set whose result-factors.json has no rows has no recorded answers: its recorded
// predictions are the control's, so pair against a saved run with --base.
// Results go to evals/.results/pr-risk/.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { FACTOR_REPEATS, averageAnswers, factorGroup, factorQuestions, factorRequests, scoreFactors, testsInChange } from '../../hooks/factors.ts'
import { forProvider } from '../../hooks/decision.ts'
import { gemini } from '../../hooks/providers/gemini.ts'
import { typesafe, typesafeBody } from '../../hooks/providers/typesafe.ts'
import { loadPrompts } from '../../../../scripts/decision-prompt-version.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const LEVELS = ['low', 'medium', 'high', 'critical']
const CONCURRENCY = 4
const RETRIES = 2
const B = 2000

const sha = (t) => createHash('sha256').update(t).digest('hex')
const decode = (_key, value) => (value?.$map ? new Map(value.$map) : value?.$set ? new Set(value.$set) : value)

export function loadSet(dir) {
  const json = (name, reviver) => JSON.parse(readFileSync(join(dir, name), 'utf8'), reviver)
  const seal = json('labels-seal.json')
  if (sha(readFileSync(join(dir, 'labels.jsonl'))) !== seal.sha256) throw new Error('labels.jsonl is not the sealed file')
  return {
    bindings: json('bindings.json'),
    frozenStates: json('factor-states.json'),
    inputs: [json('inputs-r1.json', decode), json('inputs-r2.json', decode)],
    control: json('control.json').rounds,
    plan: json('plan-factors.json'),
    result: json('result-factors.json'),
    prs: json('prs.json'),
    labels: readFileSync(join(dir, 'labels.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)),
    roster: json('roster.json').roster,
    baseline: json('baseline.json'),
  }
}

const firstPerTwin = (bindings) => [...new Map(bindings.map((b) => [b.twin, b])).values()]

function testsOfCases(bindings) {
  const paths = {}
  for (const b of bindings) (paths[b.id] ??= []).push(...b.state.files)
  return Object.fromEntries(Object.entries(paths).map(([id, ps]) => [id, testsInChange(ps)]))
}

/** Every state and request body production builds, against the frozen ones; returns the mismatch counts. */
export function portCheck(d) {
  const tests = testsOfCases(d.bindings)
  const frozen = new Map(d.frozenStates.map((s) => [s.twin, s]))
  const planned = new Map()
  for (const r of d.plan.requests) if (r.repeat === 1) (planned.get(r.twin) ?? planned.set(r.twin, []).get(r.twin)).push(r.sha256)
  let states = 0, bodies = 0, checked = 0
  for (const b of firstPerTwin(d.bindings)) {
    checked++
    const f = frozen.get(b.twin)
    const built = factorRequests(b.state, tests[b.id])
    if (!built) {
      if (!f?.skip) states++
      continue
    }
    if (!f || f.skip || f.testOnly !== built.testOnly || JSON.stringify(built.requests[0].input) !== JSON.stringify(f.state)) states++
    const hashes = built.requests.map((r) => sha(typesafeBody(d.plan.model, r)))
    if (JSON.stringify(hashes) !== JSON.stringify(planned.get(b.twin) ?? [])) bodies++
  }
  return { checked, states, bodies }
}

const { factor: FACTOR_QUESTIONS, testable: TESTABLE_QUESTIONS } = factorQuestions(false)
const ALL_FACTOR_QUESTIONS = { input: {}, questions: { ...FACTOR_QUESTIONS, ...TESTABLE_QUESTIONS } }

/** Recorded rows hold Jev's wire answers; read them as production reads a TypeSafe response. */
export function decodeRows(rows) {
  const reader = typesafe('')
  return rows.map((r) => (r.answers ? { ...r, answers: reader.decodeAnswers(ALL_FACTOR_QUESTIONS, r.answers) } : r))
}

/** Factor answers per twin: each repeat's bodies merged, then the repeats averaged, as production does. */
export function answersOf(rows) {
  const per = {}
  for (const r of rows) if (r.answers && !r.refused) ((per[r.twin] ??= {})[r.repeat] ??= []).push(r.answers)
  return Object.fromEntries(Object.entries(per).map(([twin, reps]) => [twin, averageAnswers(Object.values(reps).map((xs) => Object.assign({}, ...xs)))]))
}

/** Each round's predicted level per case; a case with no completed production round stays unpredicted. */
export function predict(d, answers, ids) {
  const frozen = new Map(d.frozenStates.map((s) => [s.twin, s]))
  return d.control.map((ctl, i) => {
    const out = {}
    for (const id of ids) {
      if (ctl[id]?.status !== 'completed' || !d.inputs[i][id]) continue
      const [, , , slices, files, statuses, testsNotRequired] = d.inputs[i][id]
      const groups = []
      let failed = 0
      for (const b of d.bindings.filter((x) => x.side === `r${i + 1}` && x.id === id)) {
        const s = frozen.get(b.twin)
        if (!s || s.skip) continue
        const g = answers[b.twin] && factorGroup(answers[b.twin], s.testOnly, b.sliceIndex ?? undefined)
        if (g) groups.push(g)
        else failed++
      }
      if (failed && !groups.length) out[id] = { level: ctl[id].predicted, scorer: 'two-axis fallback' }
      else {
        const score = scoreFactors(groups, { slices, files, statuses, testsNotRequired, context: d.prs[id]?.body ?? '' })
        out[id] = { level: LEVELS[score.rank], scorer: 'factors', credited: score.groups.some((g) => g.credit), partial: failed > 0 }
      }
    }
    return out
  })
}

const controlRounds = (d) => d.control.map((r) => Object.fromEntries(Object.entries(r).map(([id, x]) => [id, { level: x.status === 'completed' ? x.predicted : undefined }])))

const costOf = (x) => (x < 0 ? -2 * x : x)
const predOf = (round, id) => round[id]?.level ?? 'medium'

export function metrics(rounds, labels) {
  const n = labels.reduce((s, l) => s + l.weight, 0) * rounds.length
  const sum = (f) => rounds.reduce((s, r) => s + labels.reduce((t, l) => t + l.weight * f(LEVELS.indexOf(predOf(r, l.id)) - LEVELS.indexOf(l.level), l), 0), 0)
  return {
    n: labels.length,
    cost: sum(costOf) / n,
    exact: sum((x) => +(x === 0)) / n,
    over: sum((x) => +(x > 0)) / n,
    under: sum((x) => +(x < 0)) / n,
    dangerousW: sum((x, l) => +(LEVELS.indexOf(l.level) >= 2 && x < 0)) / rounds.length,
  }
}

const CASE_STATS = {
  cost: costOf,
  exact: (x) => +(x === 0),
}
// Two-sided 5% test with 80% power: a true difference this many standard errors wide is found four times in five.
const DETECTABLE_SE = 1.96 + 0.84

/** Every case predicted at one level, the floor any scorer has to beat. */
export function constantRounds(labels, level) {
  return [Object.fromEntries(labels.map((l) => [l.id, { level }]))]
}

/**
 * Paired difference in a per-case statistic (cost or exact), candidate minus base, with a repository-clustered
 * bootstrap 95% interval and the smallest difference this cohort would detect.
 */
export function pairedCI(base, cand, labels, repoOf, statistic = 'cost') {
  const ofCase = CASE_STATS[statistic]
  const caseStat = (rounds, l) => rounds.reduce((s, r) => s + ofCase(LEVELS.indexOf(predOf(r, l.id)) - LEVELS.indexOf(l.level)), 0) / rounds.length
  const delta = new Map(labels.map((l) => [l, caseStat(cand, l) - caseStat(base, l)]))
  const clusters = [...new Set(labels.map((l) => repoOf[l.id]))]
  const byCluster = Object.fromEntries(clusters.map((c) => [c, labels.filter((l) => repoOf[l.id] === c)]))
  const stat = (sample) => {
    let num = 0, den = 0
    for (const c of sample) for (const l of byCluster[c]) { num += l.weight * delta.get(l); den += l.weight }
    return den ? num / den : 0
  }
  let seed = 11
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  const boot = Array.from({ length: B }, () => stat(clusters.map(() => clusters[Math.floor(rand() * clusters.length)]))).sort((a, b) => a - b)
  const mean = boot.reduce((s, x) => s + x, 0) / B
  const se = Math.sqrt(boot.reduce((s, x) => s + (x - mean) ** 2, 0) / (B - 1))
  return { delta: stat(clusters), ci95: [boot[Math.floor(B * 0.025)], boot[Math.floor(B * 0.975) - 1]], se, detectable: DETECTABLE_SE * se, clusters: clusters.length }
}

function liveProvider(name, model) {
  const key = name === 'gemini' ? process.env.GEMINI_DECISIONS_API_KEY || process.env.GEMINI_API_KEY : process.env.TYPESAFE_API_KEY
  if (!key) throw new Error(`${name === 'gemini' ? 'GEMINI_DECISIONS_API_KEY or GEMINI_API_KEY' : 'TYPESAFE_API_KEY'} required for --live`)
  return name === 'gemini' ? gemini(key, { model }) : typesafe(key, { model })
}

async function sendAll(requests, provider, { apply, restoreAnswers }) {
  const rows = []
  const usage = { requests: 0, inputTokens: 0, outputTokens: 0, failed: 0 }
  const latencies = []
  const queue = [...requests]
  const one = async (req) => {
    const request = forProvider(apply(req.request), provider.name)
    const { url, init } = provider.encode(request)
    for (let attempt = 0; ; attempt++) {
      usage.requests++
      const started = Date.now()
      let res, text
      try {
        res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(120_000) })
        text = await res.text()
      } catch {
        if (attempt < RETRIES) continue
        return { failed: true }
      }
      latencies.push(Date.now() - started)
      if (!res.ok) {
        const { kind } = provider.failure({ status: res.status, text })
        if (kind === 'too_long') return { refused: true }
        if ((kind === 'retryable' || kind === 'rate_limit') && attempt < RETRIES) { await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); continue }
        return { failed: true }
      }
      const decoded = provider.decode(request, { text })
      if (decoded.model !== provider.model) throw new Error('model mismatch: ' + decoded.model)
      const data = JSON.parse(text)
      usage.inputTokens += data.usage?.input_tokens ?? data.usage?.total_input_tokens ?? 0
      usage.outputTokens += data.usage?.output_tokens ?? data.usage?.total_output_tokens ?? 0
      return { answers: restoreAnswers(decoded.answers) }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const req = queue.shift()
      const out = await one(req)
      if (out.failed) usage.failed++
      rows.push({ twin: req.twin, repeat: req.repeat, ...out })
    }
  }))
  latencies.sort((a, b) => a - b)
  const q = (p) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? null
  return { rows, usage: { ...usage, latencyMs: { p50: q(0.5), p95: q(0.95) } } }
}

function liveRequests(d, ids) {
  const tests = testsOfCases(d.bindings)
  const wanted = new Set(ids)
  const out = []
  for (const b of firstPerTwin(d.bindings.filter((x) => wanted.has(x.id)))) {
    const built = factorRequests(b.state, tests[b.id])
    if (!built) continue
    for (let repeat = 1; repeat <= FACTOR_REPEATS; repeat++) for (const request of built.requests) out.push({ twin: b.twin, repeat, request })
  }
  return out
}

const gitSha = () => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: HERE, encoding: 'utf8' }).stdout.trim()

function summarize(rounds, d, ids, base, repoOf) {
  const keep = new Set(ids)
  const views = {}
  for (const view of [...new Set(d.labels.map((l) => l.view))].sort()) {
    const ls = d.labels.filter((l) => l.view === view && keep.has(l.id))
    views[view] = {
      ...metrics(rounds, ls),
      vsBase: pairedCI(base, rounds, ls, repoOf),
      exactVsBase: pairedCI(base, rounds, ls, repoOf, 'exact'),
      constantMedium: metrics(constantRounds(ls, 'medium'), ls),
    }
  }
  return views
}

async function main() {
  const { values } = parseArgs({ options: {
    replay: { type: 'boolean' }, live: { type: 'boolean' }, answers: { type: 'string' }, base: { type: 'string' }, data: { type: 'string' }, limit: { type: 'string' }, model: { type: 'string' }, backend: { type: 'string', default: 'typesafe' }, prompts: { type: 'string', default: 'current' },
  } })
  if ([values.replay, values.live, values.answers].filter(Boolean).length !== 1) throw new Error('pass exactly one of --replay, --live or --answers')
  if (!['typesafe', 'gemini'].includes(values.backend)) throw new Error('--backend must be typesafe or gemini')
  const dir = resolve(values.data ?? join(HERE, 'local/data/v8'))
  if (!existsSync(join(dir, 'labels.jsonl'))) throw new Error(`no data in ${dir}: run data.mjs pull v8 first`)
  const d = loadSet(dir)
  const repoOf = Object.fromEntries(d.roster.map((r) => [r.id, r.repo]))
  const allIds = d.roster.map((r) => r.id).sort()
  const ids = values.limit ? allIds.slice(0, Number(values.limit)) : allIds
  const recorded = d.result.rows.length ? predict(d, answersOf(decodeRows(d.result.rows)), ids) : controlRounds(d)
  const base = values.base ? predict(d, answersOf(readAnswers(values.base, dir).rows), ids) : recorded
  const report = { createdAt: new Date().toISOString(), git: gitSha(), data: dir, cases: ids.length, questions: sha(JSON.stringify(d.plan.requests.map((r) => r.sha256))) }

  if (values.replay) {
    const port = portCheck(d)
    const views = summarize(recorded, d, ids, controlRounds(d), repoOf)
    const expected = Object.fromEntries(Object.entries(d.baseline.views).map(([v, byBlock]) => [v, byBlock.all.FE.cost]))
    const costMatches = Object.entries(expected).every(([v, c]) => Math.abs(views[v].cost - c) < 1e-12)
    Object.assign(report, { mode: 'replay', model: d.plan.model, port, expectedCost: expected, views, pass: port.states === 0 && port.bodies === 0 && costMatches })
  } else if (values.answers) {
    const saved = readAnswers(values.answers, dir)
    Object.assign(report, { mode: 'answers', answers: resolve(values.answers), base: values.base ? resolve(values.base) : 'recorded', backend: saved.backend, model: saved.model, prompts: saved.prompts, usage: saved.usage,
      views: summarize(predict(d, answersOf(saved.rows), ids), d, ids, base, repoOf) })
  } else {
    const provider = liveProvider(values.backend, values.model)
    const { model } = provider
    const requests = liveRequests(d, ids)
    const started = Date.now()
    const { rows, usage } = await sendAll(requests, provider, await loadPrompts(values, import.meta.dirname))
    const live = predict(d, answersOf(rows), ids)
    Object.assign(report, { mode: 'live', backend: values.backend, model, prompts: values.prompts, usage: { ...usage, wallMs: Date.now() - started }, base: values.base ? resolve(values.base) : 'recorded', views: summarize(live, d, ids, base, repoOf),
      recorded: summarize(recorded, d, ids, recorded, repoOf) })
    report.answers = saveAnswers({ createdAt: report.createdAt, git: report.git, data: dir, cases: ids, backend: values.backend, model, prompts: values.prompts, usage: report.usage, rows })
  }

  const out = join(HERE, '../.results/pr-risk')
  mkdirSync(out, { recursive: true })
  const file = join(out, `fe-${report.mode}-${report.createdAt.replace(/[:.]/g, '-')}.json`)
  writeFileSync(file, JSON.stringify(report, null, 1) + '\n')
  for (const [v, m] of Object.entries(report.views))
    console.log(describeView(v, m))
  if (report.answers) console.log(`answers: ${report.answers}`)
  if (report.port) console.log(`port: ${report.port.checked} states, ${report.port.states} state and ${report.port.bodies} body mismatches; expected cost ${JSON.stringify(report.expectedCost)}`)
  if (report.usage) console.log(`usage: ${JSON.stringify(report.usage)}`)
  console.log(`${report.pass === false ? 'FAIL' : 'ok'} → ${file}`)
  if (report.pass === false) process.exitCode = 1
}

const pp = (x) => (x * 100).toFixed(1)

function describeView(view, m) {
  const cost = `cost ${m.cost.toFixed(3)} Δ ${m.vsBase.delta.toFixed(3)} [${m.vsBase.ci95.map((x) => x.toFixed(3)).join(', ')}]`
  const exact = `exact ${pp(m.exact)}% Δ ${pp(m.exactVsBase.delta)} pp [${m.exactVsBase.ci95.map(pp).join(', ')}], detectable ±${pp(m.exactVsBase.detectable)} pp`
  return `view ${view}: n ${m.n} ${exact}; ${cost}; over ${pp(m.over)}% under ${pp(m.under)}% dangerousW ${m.dangerousW.toFixed(1)}; constant medium exact ${pp(m.constantMedium.exact)}%`
}

// Answers stay in the suite's local/, which data.mjs carries to R2; evals/.results/ is never pushed.
function saveAnswers(run) {
  const dir = join(HERE, 'local/answers')
  mkdirSync(dir, { recursive: true })
  // Runs launched together can share a millisecond, so the set and process id keep their files apart.
  const file = join(dir, `${run.model}-${run.prompts}-${basename(run.data)}-${run.createdAt.replace(/[:.]/g, '-')}-${process.pid}.json`)
  writeFileSync(file, JSON.stringify(run) + '\n', { flag: 'wx' })
  return file
}

function readAnswers(file, dir) {
  const run = JSON.parse(readFileSync(file, 'utf8'))
  if (resolve(run.data) !== dir) throw new Error(`${file} answers ${run.data}, not ${dir}`)
  return run
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
