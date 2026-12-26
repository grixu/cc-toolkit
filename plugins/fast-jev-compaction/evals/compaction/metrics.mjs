#!/usr/bin/env node
// Scores recorded keep/drop answers against what the session did with each tool call afterwards.
//
//   node plugins/fast-jev-compaction/evals/compaction/metrics.mjs plugins/fast-jev-compaction/evals/compaction/local/models/answers/<tag>/answers.jsonl
//
// Costly: an output the session used later, or fetched again, was dropped. Cheap: an output nothing used was kept.
// Calls are weighted back to how often their kind occurs, since later-used ones were sampled on purpose.
import path from 'node:path'
import { decideCall } from '../../src/compact.ts'
import { geminiWording, jevWording } from '../../src/wordings.ts'
import { auc, interval, joinAnswers, metricsArgs, percent, printTable, readJsonl, share, tune, withInterval } from '../../../../scripts/decision-eval.mjs'

const RESULT_CUTOFFS = Array.from({ length: 19 }, (_, i) => Number(((i + 1) * 0.05).toFixed(2)))

export function productionCutoffs(backend) {
  return (backend === 'gemini' ? geminiWording : jevWording).cutoffs
}

export function unitsOf(cases) {
  return cases.flatMap((c) =>
    c.labels.map((l) => ({ ...l, session: c.session, split: c.split, keepCall: c.answers[l.call].call, keepResult: c.answers[l.call].result })),
  )
}

export function action(unit, cutoffs) {
  return decideCall({ id: unit.call, tool: unit.tool, pinned: false }, unit, cutoffs).action
}

export function score(units, cutoffs) {
  return tally(units, (u) => action(u, cutoffs))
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
  }
}

function report(args) {
  const records = readJsonl(args.answers)
  const { answered, failed } = joinAnswers(readJsonl(args.data), records)
  const current = productionCutoffs(records[0]?.backend)
  const units = unitsOf(answered).filter((u) => !args['high-confidence'] || u.confidence === 'high')
  const splits = Map.groupBy(units, (u) => u.split)
  const dev = splits.get('dev') ?? []
  const unseen = [...splits].filter(([split]) => split !== 'dev')
  const cap = args.maxCostly ?? score(dev, current).costly ?? 0
  const tuned = dev.length && unseen.length ? tune(dev, [current.result, ...RESULT_CUTOFFS].map((result) => ({ ...current, result })), score, cap) : undefined

  console.log(`${answered.length} compactions answered, ${failed} failed; ${units.length} labelled calls`)
  const row = (name, list, decide) => {
    const s = tally(list, decide)
    const range = (field) => interval(list, (l) => tally(l, decide)[field], args.rounds)
    return [name, list.length, withInterval(s.costly, range('costly')), percent(s.lostUsed), percent(s.lostRefetched), withInterval(s.cheap, range('cheap'))]
  }
  const at = (cutoffs) => (u) => action(u, cutoffs)
  const readCutoff = Number((current.result - current.readOffset).toFixed(2))
  printTable(['Policy', 'Calls', 'Needed output dropped', 'of those used', 'of those fetched again', 'Unused output kept'], [
    ...[...splits].map(([split, list]) => row(`production cutoff ${current.result} (Read ${readCutoff}), ${split}`, list, at(current))),
    ...(tuned === undefined ? [] : unseen.map(([split, list]) => row(`tuned on dev to ${tuned.result}, ${split}`, list, at(tuned)))),
    row('keep everything, all', units, () => 'keep'),
    row('drop every output, all', units, () => 'drop_result'),
    row('keep only Read outputs, all', units, (u) => (u.tool === 'Read' ? 'keep' : 'drop_result')),
  ])
  if (dev.length && unseen.length && tuned === undefined) console.log(`No cutoff keeps dropped needed outputs within ${percent(cap)} on dev.`)

  const p = (used) => units.filter((u) => u.outcome !== null && (u.outcome !== 'unused') === used).map((u) => u.keepResult)
  console.log(`\nAUC of "keep the output", needed against unused, all calls unweighted: ${auc(p(true), p(false))?.toFixed(3) ?? '—'}`)
}

if (process.argv[1] === import.meta.filename) report(metricsArgs(process.argv.slice(2), path.join(import.meta.dirname, 'local/cases.jsonl')))
