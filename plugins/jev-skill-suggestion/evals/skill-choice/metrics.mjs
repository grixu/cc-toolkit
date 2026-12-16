#!/usr/bin/env node
// Scores the skill the policy would suggest against the skill the request turned out to use.
//
//   node plugins/jev-skill-suggestion/evals/skill-choice/metrics.mjs plugins/jev-skill-suggestion/evals/.results/skill-choice/<tag>/answers.jsonl
//
// Costly: a wrong skill is suggested, whether the request needed another one or none. Cheap: nothing is suggested for
// a request that used a skill.
import path from 'node:path'
import { decide } from '../../hooks/policy.ts'
import { auc, interval, joinAnswers, metricsArgs, percent, printTable, readJsonl, share, tune, withInterval } from '../../../../scripts/decision-eval.mjs'
import { isCircular } from './cases.mjs'

export const CURRENT = { gateThreshold: 0.3, fitsThreshold: 0.3 }
const STEPS = Array.from({ length: 19 }, (_, i) => Number(((i + 1) * 0.05).toFixed(2)))
const GRID = [CURRENT, ...STEPS.flatMap((gateThreshold) => STEPS.map((fitsThreshold) => ({ gateThreshold, fitsThreshold })))]

export function suggested({ answers }, cutoffs) {
  const skills = answers.candidates.map((name) => ({ name, description: '' }))
  return decide(answers.wide, answers.rerank, skills, { shortlist: skills.length, ...cutoffs }, true).name
}

export function score(cases, cutoffs) {
  return tally(cases, (c) => suggested(c, cutoffs))
}

function tally(cases, pick) {
  const needing = cases.filter((c) => c.label.length)
  const wrong = (c) => pick(c) !== null && !c.label.includes(pick(c))
  return {
    costly: share(cases.filter(wrong).length, cases.length),
    wrongSkill: share(needing.filter(wrong).length, needing.length),
    needless: share(cases.filter((c) => !c.label.length && wrong(c)).length, cases.length - needing.length),
    cheap: share(needing.filter((c) => pick(c) === null).length, needing.length) ?? 0,
    right: share(needing.filter((c) => c.label.includes(pick(c))).length, needing.length),
  }
}

function report(args) {
  const kept = readJsonl(args.data).filter((c) => !args['high-confidence'] || c.confidence === 'high')
  const scored = kept.filter((c) => !isCircular(c))
  const { answered, failed } = joinAnswers(scored, readJsonl(args.answers))
  const [dev, holdout] = ['dev', 'holdout'].map((split) => answered.filter((c) => c.split === split))
  const cap = args.maxCostly ?? score(dev, CURRENT).costly ?? 0
  const tuned = tune(dev, GRID, score, cap)

  console.log(`${answered.length} prompts answered, ${failed} failed, ${kept.length - scored.length} circular left out`)
  const row = (name, list, pick) => {
    const s = tally(list, pick)
    const range = (field) => interval(list, (l) => tally(l, pick)[field], args.rounds)
    return [name, list.length, withInterval(s.costly, range('costly')), percent(s.wrongSkill), percent(s.needless), withInterval(s.cheap, range('cheap')), percent(s.right)]
  }
  const at = (cutoffs) => (c) => suggested(c, cutoffs)
  printTable(['Policy', 'Prompts', 'Wrong suggestion', 'wrong skill, when one was needed', 'any skill, when none was', 'Needed skill not suggested', 'Right skill'], [
    row('current cutoffs, dev', dev, at(CURRENT)),
    row('current cutoffs, holdout', holdout, at(CURRENT)),
    ...(tuned ? [row(`tuned on dev ${JSON.stringify(tuned)}, holdout`, holdout, at(tuned))] : []),
    row('never suggest, holdout', holdout, () => null),
    row('always the top of the ranking, holdout', holdout, (c) => c.answers.wide.ranked[0]?.name ?? null),
  ])
  if (!tuned) console.log(`No cutoffs keep wrong suggestions within ${percent(cap)} on dev.`)

  const needing = answered.filter((c) => c.label.length)
  const shortlisted = needing.filter((c) => c.answers.candidates.some((name) => c.label.includes(name)))
  const gate = (needs) => answered.filter((c) => !!c.label.length === needs && c.answers.wide.gate !== null).map((c) => c.answers.wide.gate)
  console.log(`\nNeeded skill in the shortlist: ${percent(share(shortlisted.length, needing.length))} of ${needing.length}; AUC of the gate: ${auc(gate(true), gate(false))?.toFixed(3) ?? '—'}`)
}

if (process.argv[1] === import.meta.filename) report(metricsArgs(process.argv.slice(2), path.join(import.meta.dirname, 'local/cases.jsonl')))
