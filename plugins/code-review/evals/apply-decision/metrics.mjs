#!/usr/bin/env node
// Scores recorded answers against the owner's labels.
//
//   node plugins/code-review/evals/apply-decision/metrics.mjs evals/.results/apply-decision/<tag>/answers.typesafe.jsonl
//   ... dev.jsonl holdout.jsonl                       # several answer files are scored as one pool
//   ... --scope all                                   # also the security, spec and boy-scout fixes production never sends
//   ... --high-confidence --data local/decisions.code.jsonl,local/holdout/decisions.code.jsonl
//
// A case counts as positive when the owner applied the fix as proposed; skip, alternative, conditional and clarify
// are negatives, since each needed the owner. Reports the policy's automation rate (fixes applied without asking),
// its wrong auto-applies (negatives it applied), the share of negatives it routed to the owner and a 95% upper bound
// on the share of negatives it would apply.
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { THRESHOLDS } from '../../hooks/apply-decision.ts'
import { auc, bootstrapRuns, byRun, crossValidated, isLowConfidence, knownIds, lowConfidenceIds, productionIds, missUpperBound, pct, readAnswers, score, toCases, tune } from './scoring.mjs'

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    budget: { type: 'string', default: '0,1,2' },
    bootstrap: { type: 'string', default: '2000' },
    'high-confidence': { type: 'boolean', default: false },
    data: { type: 'string', default: new URL('./local/decisions.code.jsonl', import.meta.url).pathname },
    scope: { type: 'string', default: 'production' },
    json: { type: 'string' },
  },
})
if (!positionals.length) throw new Error('usage: metrics.mjs <answers.jsonl>...')

const records = readAnswers(positionals)
const backends = new Set(records.map((r) => r.backend))
if (backends.size !== 1) throw new Error('score one backend at a time; thresholds differ between them')
const DEFAULT_THRESHOLDS = THRESHOLDS[[...backends][0]]
if (!['production', 'all'].includes(args.scope)) throw new Error('--scope must be production or all')
let cases = toCases(records)
if (args.scope === 'production') {
  const sent = productionIds(args.data.split(','))
  const known = knownIds(args.data.split(','))
  const unknown = cases.filter((c) => !known.has(c.id))
  if (unknown.length) throw new Error(`${unknown.length} answers are not in --data (first: ${unknown[0].id}); pass the cases they were run on`)
  cases = cases.filter((c) => sent.has(c.id))
}
if (args['high-confidence']) {
  const low = lowConfidenceIds(args.data.split(','))
  cases = cases.filter((c) => !isLowConfidence(c, low))
}

const failed = cases.filter((c) => !c.ok).length
const labels = Object.entries(cases.reduce((o, c) => ({ ...o, [c.label]: (o[c.label] ?? 0) + 1 }), {}))
const rounds = Number(args.bootstrap)
const negatives = cases.filter((c) => !c.positive).length

console.log(`scope ${args.scope} · cases ${cases.length} (runs ${byRun(cases).size}, failed requests ${failed}) · labels ${labels.map(([k, v]) => `${k} ${v}`).join(', ')}`)
console.log(`AUC of max(needs_owner_facts, remedy_choice) (apply vs the rest): ${auc(cases)?.toFixed(3) ?? '—'}`)
printMeanAnswers()
const summary = printPolicies()
printDefaultInterval()
for (const budget of Object.keys(summary.budgets)) {
  const t = summary.budgets[budget].inSample?.t
  if (t) console.log(`Thresholds tuned at ≤${budget}: ${JSON.stringify(t)}`)
}
if (args.json) fs.writeFileSync(args.json, JSON.stringify(summary, null, 2) + '\n')

function printMeanAnswers() {
  console.log('\nMean answer by label (apply / the rest):')
  for (const key of [...new Set(cases.flatMap((c) => Object.keys(c.answers)))]) {
    const v = (c) => (c.answers[key]?.type === 'binary' ? c.answers[key].p : c.answers[key]?.expected)
    const mean = (l) => {
      const xs = l.map(v).filter((x) => Number.isFinite(x))
      return xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(2) : '—'
    }
    console.log(`  ${key.padEnd(18)} ${mean(cases.filter((c) => c.positive))} / ${mean(cases.filter((c) => !c.positive))}`)
  }
}

function printPolicies() {
  const rows = [
    ['always apply', { automation: 1, wrong: negatives }],
    ['always ask', { automation: 0, wrong: 0, noBound: true }],
    ['default thresholds', score(cases, DEFAULT_THRESHOLDS)],
  ]
  const summary = { cases: cases.length, failed, auc: auc(cases), default: score(cases, DEFAULT_THRESHOLDS), budgets: {} }
  for (const budget of args.budget.split(',').map(Number)) {
    const best = tune(cases, budget)
    const { decisions, ...cv } = crossValidated(cases, budget)
    if (best) rows.push([`tuned, ≤${budget} wrong (in-sample)`, best.s])
    rows.push([`tuned, ≤${budget} wrong (leave-one-run-out)`, cv])
    summary.budgets[budget] = { inSample: best, crossValidated: cv }
  }

  console.log('\n| Policy | Automation | Wrong auto-applies | Negatives asked | Negatives applied, 95% upper bound |')
  console.log('|---|---|---|---|---|')
  for (const [name, s] of rows)
    console.log(`| ${name} | ${pct(s.automation)} | ${s.wrong} | ${pct(negatives ? 1 - s.wrong / negatives : null)} | ${pct(s.noBound ? null : missUpperBound(s.wrong, negatives))} |`)
  return summary
}

function printDefaultInterval() {
  const groups = byRun(cases)
  const [lo, hi] = bootstrapRuns([...groups.keys()], (runs) => score(runs.flatMap((r) => groups.get(r)), DEFAULT_THRESHOLDS).automation, rounds)
  console.log(`\nDefault thresholds, automation 95% CI (bootstrap by run): ${pct(lo)} – ${pct(hi)}`)
}
