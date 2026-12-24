#!/usr/bin/env node
// Scores recorded proof signals against the proof each pull request ended up with.
//
//   node plugins/pr-proof/evals/proof-signals/metrics.mjs plugins/pr-proof/evals/.results/proof-signals/<tag>/answers.jsonl
//
// A unit is one kind of proof on one pull request. Costly: needed proof the signals reject or suppress. Cheap: proof
// suggested and not needed. An uncertain signal goes to the user and is reported apart.
import path from 'node:path'
import { CUTOFFS, KIND_OF_FACT } from '../../hooks/signals.ts'
import { auc, interval, joinAnswers, metricsArgs, percent, printTable, readJsonl, share, tune, withInterval } from '../../../../scripts/decision-eval.mjs'

const STEPS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
// Production's cutoffs come first, so a tie keeps them; the grid keeps production's suppression.
const gridFor = (current) => [current, ...STEPS.flatMap((rejectAt) => STEPS.filter((suggestAt) => suggestAt > rejectAt).map((suggestAt) => ({ suggestAt, rejectAt, suppressAt: current.suppressAt })))]

export function unitsOf(cases) {
  return cases.flatMap((c) => {
    const noChange = Math.min(...c.answers.map((a) => a.no_behavior_change.p))
    return Object.entries(KIND_OF_FACT)
      .filter(([, kind]) => c.label[kind] !== null)
      .map(([fact, kind]) => ({ session: c.session, split: c.split, kind, needed: c.label[kind], p: Math.max(...c.answers.map((a) => a[fact].p)), noChange }))
  })
}

export function verdict(unit, { suggestAt, rejectAt, suppressAt }) {
  if (unit.noChange >= suppressAt || unit.p <= rejectAt) return 'reject'
  return unit.p >= suggestAt ? 'suggest' : 'uncertain'
}

export function score(units, cutoffs) {
  return tally(units, (u) => verdict(u, cutoffs))
}

function tally(units, decide) {
  const needed = units.filter((u) => u.needed)
  const unneeded = units.filter((u) => !u.needed)
  return {
    costly: share(needed.filter((u) => decide(u) === 'reject').length, needed.length),
    falseSuggestions: share(unneeded.filter((u) => decide(u) === 'suggest').length, unneeded.length),
    uncertain: share(units.filter((u) => decide(u) === 'uncertain').length, units.length),
    // Each question put to the user costs as much attention as a wrong suggestion they have to decline.
    cheap: share(unneeded.filter((u) => decide(u) === 'suggest').length + units.filter((u) => decide(u) === 'uncertain').length, units.length),
  }
}

function report(args) {
  const records = readJsonl(args.answers)
  const CURRENT = CUTOFFS[records[0].backend]
  const { answered, failed } = joinAnswers(readJsonl(args.data).filter((c) => !args['high-confidence'] || c.confidence === 'high'), records)
  const units = unitsOf(answered)
  const of = (split) => units.filter((u) => u.split === split)
  const [dev, holdout, tunedOn] = ['dev', 'holdout', 'tuned_on'].map(of)
  const cap = args.maxCostly ?? score(dev, CURRENT).costly ?? 0
  const tuned = tune(dev, gridFor(CURRENT), score, cap)

  console.log(`${answered.length} pull requests answered, ${failed} failed; ${units.length} proof kinds`)
  const row = (name, list, decide) => {
    const s = tally(list, decide)
    return [name, list.length, withInterval(s.costly, interval(list, (l) => tally(l, decide).costly, args.rounds)), withInterval(s.falseSuggestions, interval(list, (l) => tally(l, decide).falseSuggestions, args.rounds)), percent(s.uncertain)]
  }
  const at = (cutoffs) => (u) => verdict(u, cutoffs)
  printTable(['Policy', 'Kinds', 'Needed proof missed', 'Unneeded proof suggested', 'Left to the user'], [
    row('current cutoffs, dev', dev, at(CURRENT)),
    row('current cutoffs, holdout', holdout, at(CURRENT)),
    ...(tuned ? [row(`tuned on dev ${JSON.stringify(tuned)}, holdout`, holdout, at(tuned))] : []),
    row('suggest every kind, holdout', holdout, () => 'suggest'),
    row('suggest nothing, holdout', holdout, () => 'reject'),
    row('suggest terminal only, holdout', holdout, (u) => (u.kind === 'terminal' ? 'suggest' : 'reject')),
    row('current cutoffs, the set the questions were written on', tunedOn, at(CURRENT)),
  ])
  if (!tuned) console.log(`No cutoff keeps missed proof within ${percent(cap)} on dev.`)

  const fresh = [...dev, ...holdout]
  printTable(['Proof', 'Needed', 'Not needed', 'AUC'], Object.values(KIND_OF_FACT).map((kind) => {
    const p = (needed) => fresh.filter((u) => u.kind === kind && u.needed === needed).map((u) => u.p)
    return [kind, p(true).length, p(false).length, auc(p(true), p(false))?.toFixed(3) ?? '—']
  }))
}

if (process.argv[1] === import.meta.filename) report(metricsArgs(process.argv.slice(2), path.join(import.meta.dirname, 'local/cases.jsonl')))
