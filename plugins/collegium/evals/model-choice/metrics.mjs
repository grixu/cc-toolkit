#!/usr/bin/env node
// Scores the picked tier and effort against what the user chose for the same work.
//
//   node plugins/collegium/evals/model-choice/metrics.mjs plugins/collegium/evals/.results/model-choice/<tag>/answers.jsonl
//
// Costly: a weaker tier than the user chose. Cheap: a stronger one, which only costs money. Production takes the most
// probable option as it is, so there is no cutoff to tune here.
import path from 'node:path'
import { TIERS } from '../../hooks/config.ts'
import { interval, joinAnswers, metricsArgs, percent, printTable, readJsonl, share, withInterval } from '../../../../scripts/decision-eval.mjs'

const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent']
// TIERS runs from the strongest to the cheapest.
const strength = (tier) => TIERS.length - TIERS.indexOf(tier)

export function score(cases, pick = (c) => c.answers.tier) {
  const gap = (c) => strength(pick(c)) - strength(c.label.tier)
  return {
    costly: share(cases.filter((c) => gap(c) < 0).length, cases.length),
    cheap: share(cases.filter((c) => gap(c) > 0).length, cases.length),
    right: share(cases.filter((c) => gap(c) === 0).length, cases.length),
  }
}

export function effortScore(cases) {
  const labelled = cases.filter((c) => c.label.effort && c.answers.effort)
  const gap = (c) => EFFORTS.indexOf(c.answers.effort) - EFFORTS.indexOf(c.label.effort)
  return {
    cases: labelled.length,
    right: share(labelled.filter((c) => gap(c) === 0).length, labelled.length),
    lower: share(labelled.filter((c) => gap(c) < 0).length, labelled.length),
    higher: share(labelled.filter((c) => gap(c) > 0).length, labelled.length),
  }
}

function report(args) {
  const { answered, failed } = joinAnswers(readJsonl(args.data), readJsonl(args.answers))
  // One choice by the user can label many tasks, so the choice is what the interval resamples, not the session.
  const labelled = answered.filter((c) => c.label.tier && (!args['high-confidence'] || c.confidence === 'high')).map((c) => ({ ...c, session: c.decision }))
  const unlabelled = answered.filter((c) => !c.label.tier)
  console.log(`${answered.length} tasks answered, ${failed} failed; ${labelled.length} labelled by ${new Set(labelled.map((c) => c.decision)).size} choices of the user`)

  const row = (name, list, pick) => {
    const s = score(list, pick)
    const range = (field) => interval(list, (l) => score(l, pick)[field], args.rounds)
    return [name, list.length, withInterval(s.costly, range('costly')), withInterval(s.cheap, range('cheap')), withInterval(s.right, range('right'))]
  }
  printTable(['Policy', 'Tasks', 'Weaker than chosen', 'Stronger than chosen', 'Same tier'], [
    row('picked', labelled),
    ...['dev', 'holdout'].map((split) => row(`picked, ${split}`, labelled.filter((c) => c.split === split))),
    ...TIERS.map((tier) => row(`always ${tier}`, labelled, () => tier)),
  ])

  const counts = (list) => TIERS.map((tier) => list.filter((c) => c.answers.tier === tier).length)
  printTable(['The user chose', ...TIERS.map((tier) => `picked ${tier}`)], [...TIERS.map((tier) => [tier, ...counts(labelled.filter((c) => c.label.tier === tier))]), ['nothing (unlabelled)', ...counts(unlabelled)]])

  const effort = effortScore(labelled)
  console.log(`\nEffort, ${effort.cases} labelled: ${percent(effort.right)} the same, ${percent(effort.lower)} lower, ${percent(effort.higher)} higher`)
}

if (process.argv[1] === import.meta.filename) report(metricsArgs(process.argv.slice(2), path.join(import.meta.dirname, 'local/cases.jsonl')))
