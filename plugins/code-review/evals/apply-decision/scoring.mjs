// Scoring shared by metrics.mjs and compare.mjs: the policy's decisions, threshold tuning and bootstraps by run.
import fs from 'node:fs'
import { alwaysWalked, walkDecision } from '../../hooks/apply-decision.ts'
import { loadCases } from './cases.mjs'

export function readAnswers(files) {
  return files.flatMap((file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))
}

export function toCases(records) {
  return records.map((r) => ({ id: r.id, run: r.id.split(':')[0], positive: r.label === 'apply', label: r.label, ok: r.ok, ms: r.ms, answers: r.answers ?? {} }))
}

// Keys a case by the decision it came from, so answers can be matched to the confidence recorded in the data files.
export function lowConfidenceIds(dataFiles) {
  const low = new Set()
  for (const d of readAnswers(dataFiles)) if (d.confidence === 'low') low.add(`${d.run}:${d.ask_id.slice(-8)}:${d.option ?? d.header}`)
  return low
}

// Only the fixes production sends to the model: security, spec and boy-scout fixes are walked without asking it. A
// family the recorded report did not print stays in, since production gets it from the walking agent.
export function productionIds(dataFiles) {
  const ids = new Set()
  for (const file of dataFiles)
    for (const c of loadCases(file))
      if (!alwaysWalked(String(c.finding.family ?? '').toLowerCase(), c.finding.boyScout)) ids.add(c.id)
  return ids
}

export function knownIds(dataFiles) {
  return new Set(dataFiles.flatMap((file) => loadCases(file).map((c) => c.id)))
}

export const isLowConfidence = (c, low) => low.has(c.id.replace(/#\d+$/, ''))

export const decide = (c, t) => (c.ok ? walkDecision(c.answers, t).decision : 'ask')

export function score(list, t) {
  let auto = 0
  let wrong = 0
  let negatives = 0
  let negativesAsked = 0
  for (const c of list) {
    const d = decide(c, t)
    if (!c.positive) negatives++
    if (d === 'apply') {
      auto++
      if (!c.positive) wrong++
    } else if (!c.positive) negativesAsked++
  }
  return { n: list.length, auto, wrong, automation: auto / list.length, negatives, negativeRecall: negatives ? negativesAsked / negatives : null }
}

// Higher means safer to apply: minus the larger of the two gate probabilities.
export const gateScore = (c) => -Math.max(c.answers.needs_owner_facts?.p ?? 1, c.answers.remedy_choice?.p ?? 1)

export function auc(list) {
  const pos = list.filter((c) => c.ok && c.positive).map(gateScore)
  const neg = list.filter((c) => c.ok && !c.positive).map(gateScore)
  if (!pos.length || !neg.length) return null
  let wins = 0
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0
  return wins / (pos.length * neg.length)
}

// Fine steps where Gemini's probabilities sit, coarse ones up to Jev's.
const FINE = Array.from({ length: 11 }, (_, i) => +(0.05 + 0.025 * i).toFixed(3))
const STEPS = [...FINE, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1.01]
export const GRID = STEPS.flatMap((facts) => STEPS.map((remedy) => ({ facts, remedy })))

// The thresholds with the most automation whose wrong auto-applies stay within `budget`; ties go to the stricter grid point.
// `back` moves each threshold that many steps stricter than the pick, a safety margin for runs it has not seen.
export function tune(list, budget, back = 0) {
  let best = null
  for (const t of GRID) {
    const s = score(list, t)
    if (s.wrong > budget) continue
    if (!best || s.auto > best.s.auto) best = { t, s }
  }
  if (!best || !back) return best
  const t = { facts: stricter(best.t.facts, back), remedy: stricter(best.t.remedy, back) }
  return { t, s: score(list, t) }
}

function stricter(value, back) {
  return STEPS[Math.max(0, STEPS.indexOf(value) - back)]
}

// Leave one run out: tune on the other runs and decide the held-out run's cases. Returns each case's decision too, so
// two models can be compared case by case.
export function crossValidated(list, budget, back = 0) {
  const decisions = new Map()
  for (const run of new Set(list.map((c) => c.run))) {
    const best = tune(list.filter((c) => c.run !== run), budget, back)
    for (const c of list.filter((x) => x.run === run)) decisions.set(c.id, best ? decide(c, best.t) : 'ask')
  }
  let auto = 0
  let wrong = 0
  for (const c of list)
    if (decisions.get(c.id) === 'apply') {
      auto++
      if (!c.positive) wrong++
    }
  return { auto, wrong, automation: auto / list.length, decisions }
}

// Resamples whole runs; `fn` gets the run ids drawn, so paired statistics can look up both arms.
export function bootstrapRuns(runs, fn, rounds, seed = 7) {
  let s = seed
  const rand = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  const values = []
  for (let i = 0; i < rounds; i++) {
    const x = fn(Array.from({ length: runs.length }, () => runs[Math.floor(rand() * runs.length)]))
    if (x !== null && Number.isFinite(x)) values.push(x)
  }
  values.sort((a, b) => a - b)
  return [values[Math.floor(values.length * 0.025)], values[Math.floor(values.length * 0.975)]]
}

export function byRun(list) {
  const groups = new Map()
  for (const c of list) groups.set(c.run, [...(groups.get(c.run) ?? []), c])
  return groups
}

// One-sided 95% Clopper–Pearson upper bound on the share of negatives the policy applies, given `wrong` of `negatives`.
export function missUpperBound(wrong, negatives) {
  if (!negatives) return null
  if (wrong >= negatives) return 1
  const cdf = (p) => {
    let sum = 0
    let term = (1 - p) ** negatives
    for (let k = 0; k <= wrong; k++) {
      sum += term
      term *= ((negatives - k) / (k + 1)) * (p / (1 - p))
    }
    return sum
  }
  let lo = wrong / negatives
  let hi = 1
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (cdf(mid) > 0.05) lo = mid
    else hi = mid
  }
  return hi
}

export const pct = (x) => (x === null || x === undefined ? '—' : `${(100 * x).toFixed(1)}%`)
