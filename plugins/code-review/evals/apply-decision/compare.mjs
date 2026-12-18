#!/usr/bin/env node
// Compares decision models on the same cases: each arm's quality at its own tuned thresholds, then every pair's
// agreement and paired differences.
//
//   node plugins/code-review/evals/apply-decision/compare.mjs \
//     --arm v1=<dev answers>,<holdout answers> --arm jev116=<dev answers>,<holdout answers> \
//     --data local/decisions.code.jsonl,local/holdout/decisions.code.jsonl \
//     --sets dev,holdout --subset live=local/holdout/decision-model-runs.txt --budget 0 --realized 1
//
// Each arm's files are pooled and its thresholds tuned leave-one-run-out at the budget of wrong auto-applies, so arms
// whose probabilities sit on different scales are compared at the same risk. `--sets` names each file position for the
// per-set rows; `--subset name=file` lists run ids reported apart (and their complement). `--scope production` (the
// default) keeps only the fixes production sends to the model, which needs the cases' `--data` files. `--realized n`
// makes each arm's thresholds stricter, a grid step at a time, until its leave-one-run-out wrong auto-applies are at
// most n, so arms are compared at the same realized risk (the margin is picked on the pool and reported).
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { THRESHOLDS } from '../../hooks/apply-decision.ts'
import { auc, bootstrapRuns, crossValidated, gateScore, knownIds, missUpperBound, pct, productionIds, readAnswers, score, toCases } from './scoring.mjs'

const { values: args } = parseArgs({
  options: {
    arm: { type: 'string', multiple: true },
    sets: { type: 'string' },
    subset: { type: 'string' },
    budget: { type: 'string', default: '0' },
    data: { type: 'string' },
    scope: { type: 'string', default: 'production' },
    match: { type: 'string', default: '0.3' },
    realized: { type: 'string' },
    bootstrap: { type: 'string', default: '2000' },
  },
})
if (!args.arm?.length) throw new Error('usage: compare.mjs --arm name=file[,file] ...')

const budget = Number(args.budget)
const rounds = Number(args.bootstrap)
const setNames = args.sets?.split(',') ?? []
if (args.scope === 'production' && !args.data) throw new Error('--scope production needs --data with the cases behind the answers')
const sent = args.scope === 'production' ? productionIds(args.data.split(',')) : null
const known = args.data ? knownIds(args.data.split(',')) : null
const arms = args.arm.map(loadArm)
const subsets = loadSubsets()

console.log(`Scope: ${args.scope}. Budget: ≤${budget} wrong auto-applies per pool, thresholds tuned leave-one-run-out per arm${args.realized === undefined ? '' : `, made stricter until ≤${args.realized} wrong out of sample`}.`)
console.log(`Margin (grid steps stricter): ${arms.map((a) => `${a.name} ${a.back}`).join(', ')}\n`)
printArms()
printMeans()
for (let i = 0; i < arms.length; i++) for (let j = i + 1; j < arms.length; j++) printPair(arms[i], arms[j])

function loadArm(spec) {
  const [name, list] = spec.split('=')
  const files = list.split(',')
  const cases = files
    .flatMap((file, i) => toCases(readAnswers([file])).map((c) => ({ ...c, set: setNames[i] ?? `set${i}` })))
    .filter((c) => !sent || sent.has(c.id))
  const unknown = known ? files.flatMap((f) => readAnswers([f])).filter((r) => !known.has(r.id)) : []
  if (unknown.length) throw new Error(`${name}: ${unknown.length} answers are not in --data (first: ${unknown[0].id})`)
  const backend = readAnswers([files[0]])[0].backend
  const { back, cv } = withinRealized(cases)
  return { name, backend, back, cases, byId: new Map(cases.map((c) => [c.id, c])), decisions: cv.decisions }
}

function withinRealized(cases) {
  const MAX_BACK = 10
  const limit = args.realized === undefined ? Infinity : Number(args.realized)
  for (let back = 0; back < MAX_BACK; back++) {
    const cv = crossValidated(cases, budget, back)
    if (cv.wrong <= limit) return { back, cv }
  }
  return { back: MAX_BACK, cv: crossValidated(cases, budget, MAX_BACK) }
}

function loadSubsets() {
  const groups = [['all', () => true]]
  for (const set of setNames) groups.push([set, (c) => c.set === set])
  if (args.subset) {
    const [name, file] = args.subset.split('=')
    const runs = new Set(fs.readFileSync(file, 'utf8').split('\n').filter(Boolean))
    groups.push([name, (c) => runs.has(c.run)], [`not ${name}`, (c) => !runs.has(c.run) && c.set !== setNames[0]])
  }
  return groups
}

function printArms() {
  console.log('| Arm | Cases | Failed | AUC (95% CI) | Default thresholds: auto / wrong | LORO: auto / wrong | Negatives applied, 95% UB | p50 / p90 ms |')
  console.log('|---|---|---|---|---|---|---|---|')
  for (const arm of arms)
    for (const [label, keep] of subsets) {
      const list = arm.cases.filter(keep)
      if (!list.length) continue
      const negatives = list.filter((c) => !c.positive).length
      const loro = looLoro(arm, list)
      const def = score(list, THRESHOLDS[arm.backend])
      const ms = list.map((c) => c.ms).sort((a, b) => a - b)
      console.log(
        `| ${arm.name} · ${label} | ${list.length} | ${list.filter((c) => !c.ok).length} | ${fmt(auc(list))} (${aucCI(list).map(fmt).join('–')}) | ${pct(def.automation)} / ${def.wrong} | ${pct(loro.automation)} / ${loro.wrong} | ${pct(missUpperBound(loro.wrong, negatives))} | ${ms[Math.floor(ms.length / 2)]} / ${ms[Math.floor(ms.length * 0.9)]} |`,
      )
    }
}

function printMeans() {
  console.log('\nMean p by label, apply / the rest (needs_owner_facts · remedy_choice):')
  for (const arm of arms) {
    const mean = (key, positive) => {
      const xs = arm.cases.filter((c) => c.ok && c.positive === positive).map((c) => c.answers[key]?.p)
      return (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(2)
    }
    console.log(`  ${arm.name.padEnd(10)} ${mean('needs_owner_facts', true)} / ${mean('needs_owner_facts', false)} · ${mean('remedy_choice', true)} / ${mean('remedy_choice', false)}`)
  }
}

function printPair(a, b) {
  const shared = a.cases.filter((c) => c.ok && b.byId.get(c.id)?.ok)
  const runs = [...new Set(shared.map((c) => c.run))]
  const inRuns = (drawn) => drawn.flatMap((r) => shared.filter((c) => c.run === r))
  const other = (c) => b.byId.get(c.id)
  const autoRate = (arm, list) => list.filter((c) => arm.decisions.get(c.id) === 'apply').length / list.length

  console.log(`\n## ${a.name} vs ${b.name} (${shared.length} shared cases)`)
  console.log(`Spearman of gate scores: ${spearman(shared.map(gateScore), shared.map((c) => gateScore(other(c)))).toFixed(3)}`)
  const dAuc = bootstrapRuns(runs, (drawn) => diff(auc(inRuns(drawn)), auc(inRuns(drawn).map(other))), rounds)
  console.log(`AUC Δ (${a.name} − ${b.name}): ${fmt(auc(shared) - auc(shared.map(other)))}, 95% CI ${dAuc.map(fmt).join(' – ')}`)
  const dAuto = bootstrapRuns(runs, (drawn) => autoRate(a, inRuns(drawn)) - autoRate(b, inRuns(drawn).map(other)), rounds)
  console.log(`LORO automation Δ: ${pct(autoRate(a, shared) - autoRate(b, shared.map(other)))}, 95% CI ${dAuto.map(pct).join(' – ')}`)
  printMatched(a, b, shared)
}

// Each arm applies its safest share `match` of the shared cases, so the overlap shows which fixes the two models trust.
function printMatched(a, b, shared) {
  const share = Number(args.match)
  const trusted = (arm, list) => {
    const ranked = [...list].sort((x, y) => gateScore(y) - gateScore(x))
    return new Set(ranked.slice(0, Math.round(list.length * share)).map((c) => c.id))
  }
  const ta = trusted(a, shared)
  const tb = trusted(b, shared.map((c) => b.byId.get(c.id)))
  const count = (keep) => {
    const list = shared.filter(keep)
    return `${list.length} (negatives ${list.filter((c) => !c.positive).length})`
  }
  console.log(`At ${pct(share)} automation each: both ${count((c) => ta.has(c.id) && tb.has(c.id))}, only ${a.name} ${count((c) => ta.has(c.id) && !tb.has(c.id))}, only ${b.name} ${count((c) => !ta.has(c.id) && tb.has(c.id))}`)
}

function looLoro(arm, list) {
  const auto = list.filter((c) => arm.decisions.get(c.id) === 'apply')
  return { automation: auto.length / list.length, wrong: auto.filter((c) => !c.positive).length }
}

function aucCI(list) {
  const runs = [...new Set(list.map((c) => c.run))]
  return bootstrapRuns(runs, (drawn) => auc(drawn.flatMap((r) => list.filter((c) => c.run === r))), Math.min(rounds, 1000))
}

function spearman(xs, ys) {
  const rank = (v) => {
    const order = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0])
    const r = new Array(v.length)
    for (let i = 0; i < order.length; ) {
      let j = i
      while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++
      for (let k = i; k <= j; k++) r[order[k][1]] = (i + j) / 2
      i = j + 1
    }
    return r
  }
  const rx = rank(xs)
  const ry = rank(ys)
  const m = (v) => v.reduce((s, x) => s + x, 0) / v.length
  const mx = m(rx)
  const my = m(ry)
  let num = 0
  let dx = 0
  let dy = 0
  for (let i = 0; i < rx.length; i++) {
    num += (rx[i] - mx) * (ry[i] - my)
    dx += (rx[i] - mx) ** 2
    dy += (ry[i] - my) ** 2
  }
  return num / Math.sqrt(dx * dy)
}

function diff(x, y) {
  return x === null || y === null ? null : x - y
}

function fmt(x) {
  return x === null || x === undefined ? '—' : x.toFixed(3)
}
