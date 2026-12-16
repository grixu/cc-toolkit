#!/usr/bin/env node
// Scores recorded keep/drop answers against what the session did with each tool call afterwards.
//
//   node plugins/fast-jev-compaction/evals/compaction/metrics.mjs plugins/fast-jev-compaction/evals/.results/compaction/<tag>/answers.jsonl
//
// Costly: an output the session used later, or fetched again, was dropped. Cheap: an output nothing used was kept.
// Calls are weighted back to how often their kind occurs, since later-used ones were sampled on purpose.
import path from 'node:path'
import { DEFAULT_OPTIONS, decideCall } from '../../src/compact.ts'
import { auc, interval, joinAnswers, metricsArgs, percent, printTable, readJsonl, share, tune, withInterval } from '../../../../scripts/decision-eval.mjs'

export const CURRENT = DEFAULT_OPTIONS.keepThreshold
const GRID = [CURRENT, ...Array.from({ length: 19 }, (_, i) => Number(((i + 1) * 0.05).toFixed(2)))]

export function unitsOf(cases) {
  return cases.flatMap((c) =>
    c.labels.map((l) => ({ ...l, session: c.session, split: c.split, keepCall: c.answers[l.call].call, keepResult: c.answers[l.call].result })),
  )
}

export function action(unit, keepThreshold) {
  return decideCall({ id: unit.call, tool: unit.tool, pinned: false }, unit, { keepThreshold }).action
}

export function score(units, cutoff) {
  return tally(units, (u) => action(u, cutoff))
}

function tally(units, decide) {
  // Production keeps a short output whole even when it decides to drop it, so only long ones have an outcome.
  const outputs = units.filter((u) => u.outcome !== null)
  const weigh = (list) => list.reduce((sum, u) => sum + u.weight, 0)
  const rate = (group, failed) => share(weigh(group.filter(failed)), weigh(group))
  const lost = (u) => decide(u) !== 'keep'
  return {
    costly: rate(outputs.filter((u) => u.outcome !== 'unused'), lost),
    lostUsed: rate(outputs.filter((u) => u.outcome === 'used'), lost),
    lostRefetched: rate(outputs.filter((u) => u.outcome === 'refetched'), lost),
    cheap: rate(outputs.filter((u) => u.outcome === 'unused'), (u) => !lost(u)) ?? 0,
    lostCalls: rate(units.filter((u) => u.call_used), (u) => decide(u) === 'drop_call'),
  }
}

function report(args) {
  const { answered, failed } = joinAnswers(readJsonl(args.data), readJsonl(args.answers))
  const units = unitsOf(answered).filter((u) => !args['high-confidence'] || u.confidence === 'high')
  const [dev, holdout] = ['dev', 'holdout'].map((split) => units.filter((u) => u.split === split))
  const cap = args.maxCostly ?? score(dev, CURRENT).costly ?? 0
  const tuned = tune(dev, GRID, score, cap)

  console.log(`${answered.length} compactions answered, ${failed} failed; ${units.length} labelled calls`)
  const row = (name, list, decide) => {
    const s = tally(list, decide)
    const range = (field) => interval(list, (l) => tally(l, decide)[field], args.rounds)
    return [name, list.length, withInterval(s.costly, range('costly')), percent(s.lostUsed), percent(s.lostRefetched), withInterval(s.cheap, range('cheap')), percent(s.lostCalls)]
  }
  const at = (cutoff) => (u) => action(u, cutoff)
  printTable(['Policy', 'Calls', 'Needed output dropped', 'of those used', 'of those fetched again', 'Unused output kept', 'Needed call dropped'], [
    row(`current cutoff ${CURRENT}, dev`, dev, at(CURRENT)),
    row(`current cutoff ${CURRENT}, holdout`, holdout, at(CURRENT)),
    ...(tuned === undefined ? [] : [row(`tuned on dev to ${tuned}, holdout`, holdout, at(tuned))]),
    row('keep everything, holdout', holdout, () => 'keep'),
    row('drop every output, holdout', holdout, () => 'drop_result'),
    row('keep only Read outputs, holdout', holdout, (u) => (u.tool === 'Read' ? 'keep' : 'drop_result')),
  ])
  if (tuned === undefined) console.log(`No cutoff keeps dropped needed outputs within ${percent(cap)} on dev.`)

  const p = (used) => units.filter((u) => u.outcome !== null && (u.outcome !== 'unused') === used).map((u) => u.keepResult)
  console.log(`\nAUC of "keep the output", needed against unused, all calls unweighted: ${auc(p(true), p(false))?.toFixed(3) ?? '—'}`)
}

if (process.argv[1] === import.meta.filename) report(metricsArgs(process.argv.slice(2), path.join(import.meta.dirname, 'local/cases.jsonl')))
