#!/usr/bin/env node
// Per-step model sweep for the deep-research workflow (plan step 9). The matrix in model-matrix.json lists the baseline
// (the workflow's STEP_MODELS) and arms that each change one step; every run goes through the milestone harness
// (evals/local/milestone, git-ignored), is graded by grade-run.mjs and compared with the baseline run of the same case and trial.
//
//   node sweep.mjs --dry-run [--arms a,b] [--cases id,id] [--size s] [--k n]   print the plan and the estimate, launch nothing
//   node sweep.mjs --token <work|work2|work3> --grade-token <work|work2|work3> [--tag v1] [--parallel n] [...]
//                                                                   run, grade and decide, stage by stage
//   node sweep.mjs --report [--tag v1]                              collect finished runs, print the table and decisions
//
// --size small|medium|large forces one size on every chosen case and lets --cases name dataset cases the matrix does not list;
// --ignore-ladder runs model arms without their effort arm.
// An arm's override reaches the workflow through ./.claude/deep-research.json in the run's workspace (key "models",
// forwarded by the research skill as args.models); a run counts only when state.json shows the models the arm asked for.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = resolve(HERE, '..')
const MATRIX_PATH = join(HERE, 'model-matrix.json')
const WORKFLOW_PATH = join(PLUGIN, 'workflows/deep-research.js')
const SKILL_PATH = join(PLUGIN, 'skills/research/SKILL.md')
const MILESTONE = join(HERE, 'local/milestone')
const SWEEP_DIR = join(HERE, 'local/sweep')
const RUNS_LOG = join(SWEEP_DIR, 'RUNS.md')
const SKILL_FORWARDS_MODELS = /`models`/
const SAFE_PATH = /^[\w/.-]+$/
const BASELINE_ID = 'baseline'
const MINUTES_PER_HOUR = 60
const DEFAULT_TAG = 'v1'

export function resolveModels(baselineModels, step, change) {
  if (!step) return structuredCloneJson(baselineModels)
  return { ...baselineModels, [step]: { ...baselineModels[step], ...change } }
}

export function overrideOf(arm) {
  return arm ? { [arm.step]: arm.change } : {}
}

export function validateMatrix(matrix, workflowSource) {
  const problems = []
  const workflowModels = readStepModels(workflowSource)
  if (!isDeepStrictEqual(workflowModels, matrix.baseline.models)) problems.push('baseline.models differs from STEP_MODELS in the workflow')
  const ids = new Set(matrix.arms.map((arm) => arm.id))
  for (const arm of matrix.arms) {
    if (!matrix.baseline.models[arm.step]) problems.push(arm.id + ': unknown step ' + arm.step)
    if (arm.after && !ids.has(arm.after)) problems.push(arm.id + ': unknown after ' + arm.after)
    const merged = { ...matrix.baseline.models[arm.step], ...arm.change }
    if (isDeepStrictEqual(merged, matrix.baseline.models[arm.step])) problems.push(arm.id + ': changes nothing')
  }
  if (ids.size !== matrix.arms.length) problems.push('duplicate arm ids')
  return problems
}

export function readStepModels(workflowSource) {
  const block = workflowSource.match(/const STEP_MODELS = \{([\s\S]*?)\n\}/)
  if (!block) throw new Error('no STEP_MODELS block in the workflow')
  const entries = [...block[1].matchAll(/(\w+): \{ model: '(\w+)', effort: '(\w+)' \}/g)]
  return Object.fromEntries(entries.map(([, step, model, effort]) => [step, { model, effort }]))
}

export function runIdOf(tag, configId, caseId, trial) {
  return ['sweep', tag, configId, caseId, 't' + trial].join('-')
}

export function planConfigs(matrix, { arms, ignoreLadder = false, decisions = {}, attempted = new Set() } = {}) {
  const wanted = (arm) => !arms || arms.includes(arm.id)
  const unlocked = (arm) => ignoreLadder || !arm.after || decisions[arm.after]?.verdict === 'accept'
  const baseline = { id: BASELINE_ID, step: null, change: null }
  const eligible = [baseline, ...matrix.arms.filter((arm) => wanted(arm) && unlocked(arm))]
  return eligible.filter((config) => !attempted.has(config.id))
}

export function expectedRuns(matrix, { cases, trials, size }) {
  const chosen = chosenCases(matrix, cases, size)
  return chosen.flatMap((item) => Array.from({ length: trials }, (_, i) => ({ case: item.id, size: item.size, trial: i + 1 })))
}

function chosenCases(matrix, cases, size) {
  const listed = matrix.cases.map((item) => ({ ...item, size: size ?? item.size }))
  if (!cases) return listed
  return cases.map((id) => {
    const item = listed.find((candidate) => candidate.id === id) ?? { id, size }
    if (!item.size) throw new Error('case ' + id + ' is not in the matrix: pass --size')
    return item
  })
}

export function mulberry32(seed) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function meanOfCaseMeans(valuesByCase) {
  return mean(valuesByCase.map(mean))
}

export function bootstrapCi(valuesByCase, { resamples, level, rng }) {
  const point = meanOfCaseMeans(valuesByCase)
  const draws = Array.from({ length: resamples }, () => meanOfCaseMeans(valuesByCase.map((values) => resample(values, rng))))
  draws.sort((a, b) => a - b)
  const tail = (1 - level) / 2
  return { delta: point, lo: draws[Math.floor(tail * resamples)], hi: draws[Math.min(resamples - 1, Math.ceil((1 - tail) * resamples) - 1)] }
}

// records: one { case, trial, invalid, coverage, accuracy, problems, cost, wallMin } per run; expected: the { case, trial } list.
export function decideArm({ baseline, arm, expected, rule, rng }) {
  const missing = expected.flatMap((key) => [
    ...problemOf(baseline, key, BASELINE_ID),
    ...problemOf(arm, key, 'arm'),
  ])
  if (missing.length) return { verdict: 'incomplete', reasons: missing }

  const pairs = expected.map((key) => ({ case: key.case, base: find(baseline, key), arm: find(arm, key) }))
  const deltasOf = (field) => groupByCase(pairs.map((pair) => ({ case: pair.case, value: pair.arm[field] - pair.base[field] })))
  const ci = (field) => bootstrapCi(deltasOf(field), { resamples: rule.bootstrapResamples, level: rule.ciLevel, rng })
  const result = {
    coverage: ci('coverage'),
    accuracy: ci('accuracy'),
    problems: { delta: meanOfCaseMeans(deltasOf('problems')) },
    cost: { delta: meanOfCaseMeans(deltasOf('cost')), pct: meanOfCaseMeans(deltasOf('cost')) / meanOfCaseMeans(groupByCase(pairs.map((p) => ({ case: p.case, value: p.base.cost })))) },
    wallMin: { delta: meanOfCaseMeans(deltasOf('wallMin')) },
  }
  const reasons = rejectionReasons(result, rule)
  return { verdict: reasons.length ? 'reject' : 'accept', reasons, ...result }
}

function rejectionReasons(result, rule) {
  const reasons = []
  if (!(result.coverage.lo > rule.qualityMargin)) reasons.push('coverage CI lower bound ' + fixed(result.coverage.lo) + ' is not above ' + rule.qualityMargin)
  if (!(result.accuracy.lo > rule.qualityMargin)) reasons.push('accuracy CI lower bound ' + fixed(result.accuracy.lo) + ' is not above ' + rule.qualityMargin)
  if (!(result.cost.delta < 0)) reasons.push('cost does not drop (' + fixed(result.cost.delta) + ' USD per run)')
  if (result.problems.delta > rule.maxProblemsIncrease) reasons.push('code-metric problems rise by ' + fixed(result.problems.delta) + ', above ' + rule.maxProblemsIncrease)
  return reasons
}

function problemOf(records, key, label) {
  const record = find(records, key)
  if (!record) return [label + ' ' + key.case + ' t' + key.trial + ': no run']
  return record.invalid ? [label + ' ' + key.case + ' t' + key.trial + ': ' + record.invalid] : []
}

export function runRecord({ key, meta, metrics, summary, state, hasReport, expectedModels }) {
  const base = { case: key.case, trial: key.trial }
  const invalid = invalidReason({ meta, metrics, summary, state, hasReport, expectedModels })
  if (invalid) return { ...base, invalid }
  return {
    ...base,
    invalid: null,
    coverage: coverageOf(summary.criteria_passed),
    accuracy: summary.accuracy_checkable,
    problems: problemCount(summary.code),
    cost: metrics.result.cost_usd,
    wallMin: meta.wall_ms / 60000,
    families: familyUsage(metrics.result.modelUsage),
  }
}

function invalidReason({ meta, metrics, summary, state, hasReport, expectedModels }) {
  if (!meta || meta.exit_code !== 0) return 'run did not finish cleanly'
  if (!hasReport || !state) return 'no report'
  if (!isDeepStrictEqual(state.method?.models, expectedModels)) return 'resolved models differ from the arm'
  if (!summary?.criteria_passed) return 'not graded'
  if (summary.accuracy_checkable == null) return 'no checkable claim'
  if (summary.code?.error) return 'code metrics failed'
  if (typeof metrics?.result?.cost_usd !== 'number') return 'no cost in the run stream'
  return null
}

export function coverageOf(criteriaPassed) {
  const [passed, total] = criteriaPassed.split('/').map(Number)
  return passed / total
}

// grade.mjs does not read the renderer's markup and flags every citation of an HTML report; htmlCitations is the real check.
export function problemCount(code) {
  const real = (code.problems ?? []).filter((problem) => !problem.startsWith('unresolved-citation:'))
  return real.length + (code.htmlCitations?.unresolved.length ?? 0)
}

export function familyUsage(modelUsage = {}) {
  const usage = {}
  for (const [model, row] of Object.entries(modelUsage)) {
    const family = ['opus', 'sonnet', 'haiku'].find((name) => model.includes(name)) ?? model
    const seen = usage[family] ?? { usd: 0, outputTokens: 0 }
    usage[family] = { usd: seen.usd + row.costUSD, outputTokens: seen.outputTokens + row.outputTokens }
  }
  return usage
}

function find(records, key) {
  return records.find((record) => record.case === key.case && record.trial === key.trial)
}

function groupByCase(items) {
  const byCase = new Map()
  for (const item of items) byCase.set(item.case, [...(byCase.get(item.case) ?? []), item.value])
  return [...byCase.values()]
}

function resample(values, rng) {
  return values.map(() => values[Math.floor(rng() * values.length)])
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function fixed(value) {
  return value.toFixed(3)
}

function structuredCloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

// ---------------------------------------------------------------------------------------------------------------------
// Collecting results

function collectRecords(matrix, configs, expected, tag) {
  return Object.fromEntries(configs.map((config) => [config.id, expected.map((key) => collectRecord(matrix, config, key, tag))]))
}

function collectRecord(matrix, config, key, tag) {
  const runId = runIdOf(tag, config.id, key.case, key.trial)
  const runDir = join(MILESTONE, 'runs', runId)
  const expectedModels = resolveModels(matrix.baseline.models, config.step, config.change)
  if (!existsSync(join(runDir, 'meta.json'))) return { case: key.case, trial: key.trial, invalid: 'no run' }
  const researchDir = join(runDir, 'research')
  const slug = existsSync(researchDir) ? readdirSync(researchDir)[0] : null
  const statePath = slug && join(researchDir, slug, 'state.json')
  return runRecord({
    key,
    meta: readJson(join(runDir, 'meta.json')),
    metrics: safely(() => JSON.parse(execFileSync('node', [join(MILESTONE, 'run.mjs'), 'metrics', runId], { encoding: 'utf8', maxBuffer: 64 << 20 }))),
    summary: safely(() => JSON.parse(execFileSync('node', [join(MILESTONE, 'grade-run.mjs'), 'summary', gradesDirOf(runId)], { encoding: 'utf8' }))),
    state: statePath && existsSync(statePath) ? readJson(statePath) : null,
    hasReport: Boolean(slug) && existsSync(join(researchDir, slug, 'report.html')),
    expectedModels,
  })
}

function gradesDirOf(runId) {
  return join(SWEEP_DIR, 'grades', runId)
}

function decideAll(matrix, records, expected) {
  const decisions = {}
  for (const arm of matrix.arms) {
    if (!records[arm.id] || !records[BASELINE_ID]) continue
    const rng = mulberry32(matrix.decision.seed)
    decisions[arm.id] = decideArm({ baseline: records[BASELINE_ID], arm: records[arm.id], expected, rule: matrix.decision, rng })
  }
  return decisions
}

// ---------------------------------------------------------------------------------------------------------------------
// Report

function renderReport(matrix, records, decisions, tag) {
  const rows = [
    ['config', 'n ok', 'coverage Δ [CI]', 'accuracy Δ [CI]', 'problems Δ', 'cost USD/run (Δ%)', 'wall min (Δ)', 'verdict'],
    ...[BASELINE_ID, ...matrix.arms.map((arm) => arm.id)].filter((id) => records[id]).map((id) => tableRow(id, records, decisions[id])),
  ]
  const families = Object.keys(records).map((id) => id + ': ' + familyLine(records[id]))
  const reasons = Object.entries(decisions).flatMap(([id, decision]) => decision.reasons.map((reason) => '- ' + id + ' (' + decision.verdict + '): ' + reason))
  return ['# Model sweep ' + tag, '', align(rows), '', 'Per-model-family cost and output tokens per run (the harness exposes no per-step split):', ...families.map((line) => '- ' + line), '', ...(reasons.length ? ['Why not accepted:', ...reasons, ''] : [])].join('\n')
}

function tableRow(id, records, decision) {
  const valid = records[id].filter((record) => !record.invalid)
  const stat = (field) => mean(valid.map((record) => record[field]))
  const base = id === BASELINE_ID
  const ranged = (part) => (part ? signed(part.delta) + ' [' + signed(part.lo) + ', ' + signed(part.hi) + ']' : '-')
  return [
    id,
    valid.length + '/' + records[id].length,
    base ? fixed(valid.length ? stat('coverage') : NaN) : ranged(decision?.coverage),
    base ? fixed(valid.length ? stat('accuracy') : NaN) : ranged(decision?.accuracy),
    base ? fixed(valid.length ? stat('problems') : NaN) : decision?.problems ? signed(decision.problems.delta) : '-',
    base ? '$' + fixed(valid.length ? stat('cost') : NaN) : decision?.cost ? signed(decision.cost.delta) + ' (' + Math.round(decision.cost.pct * 100) + '%)' : '-',
    base ? fixed(valid.length ? stat('wallMin') : NaN) : decision?.wallMin ? signed(decision.wallMin.delta) : '-',
    base ? 'reference' : decision?.verdict ?? 'not run',
  ]
}

function familyLine(records) {
  const valid = records.filter((record) => !record.invalid)
  if (!valid.length) return 'no valid run'
  return ['opus', 'sonnet', 'haiku'].map((family) => {
    const rows = valid.map((record) => record.families[family] ?? { usd: 0, outputTokens: 0 })
    return family + ' $' + fixed(mean(rows.map((row) => row.usd))) + ' / ' + Math.round(mean(rows.map((row) => row.outputTokens))) + ' out tok'
  }).join(', ')
}

function align(rows) {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => String(row[column]).length)))
  return rows.map((row) => row.map((cell, column) => String(cell).padEnd(widths[column])).join('  ')).join('\n')
}

function signed(value) {
  return (value >= 0 ? '+' : '') + fixed(value)
}

// ---------------------------------------------------------------------------------------------------------------------
// Dry run

function renderPlan(matrix, options, workflowSource) {
  const expected = expectedRuns(matrix, options)
  const firstStage = planConfigs(matrix, { arms: options.arms, ignoreLadder: options.ignoreLadder })
  const allConfigs = planConfigs(matrix, { arms: options.arms, ignoreLadder: true })
  const estimate = (configs) => estimateOf(matrix, expected, configs)
  const lines = [
    'Model sweep plan (tag ' + options.tag + ')',
    'cases: ' + expected.filter((key) => key.trial === 1).map((key) => key.case + ' (' + key.size + ')').join(', '),
    'trials per case: ' + options.trials + ', panel: ' + (matrix.panel ? 'on' : 'off'),
    '',
    'baseline = STEP_MODELS of the workflow (' + (validateMatrix(matrix, workflowSource).length ? 'DRIFT: ' + validateMatrix(matrix, workflowSource).join('; ') : 'matches the matrix') + ')',
    '',
    'stage 1 (' + firstStage.length + ' configs):',
    ...firstStage.map((config) => '  ' + describe(config)),
    '',
    'later stages run an arm only after the arm it follows was accepted:',
    ...allConfigs.filter((config) => !firstStage.some((first) => first.id === config.id)).map((config) => '  ' + describe(config)),
    '',
    'runs: stage 1 = ' + estimate(firstStage).runs + ', at most ' + estimate(allConfigs).runs + ' in total',
    'estimate (' + matrix.estimates.basis + '):',
    '  stage 1: ~$' + estimate(firstStage).usd.toFixed(0) + ', ~' + estimate(firstStage).hours.toFixed(1) + ' h sequential',
    '  at most: ~$' + estimate(allConfigs).usd.toFixed(0) + ', ~' + estimate(allConfigs).hours.toFixed(1) + ' h sequential',
    '  grading adds the judge calls of grade-run.mjs on the grade token',
    '',
    'run id: ' + runIdOf(options.tag, firstStage[1]?.id ?? BASELINE_ID, expected[0].case, 1),
    'override channel: ' + (SKILL_FORWARDS_MODELS.test(readFileSync(SKILL_PATH, 'utf8')) ? 'the research skill forwards "models" from .claude/deep-research.json' : 'MISSING: the research skill does not forward "models"; arms are refused until it does'),
  ]
  return lines.join('\n')
}

function describe(config) {
  if (!config.step) return BASELINE_ID + ': STEP_MODELS as is'
  const change = Object.entries(config.change).map(([key, value]) => key + ' -> ' + value).join(', ')
  return config.id + ': ' + config.step + ' ' + change + (config.after ? ' (after ' + config.after + ')' : '')
}

function estimateOf(matrix, expected, configs) {
  const runs = configs.length * expected.length
  const sum = (table) => configs.length * expected.reduce((total, key) => total + table[key.size], 0)
  return { runs, usd: sum(matrix.estimates.usdPerRun), hours: sum(matrix.estimates.minutesPerRun) / MINUTES_PER_HOUR }
}

// ---------------------------------------------------------------------------------------------------------------------
// Live run

async function runSweep(matrix, options) {
  requireTokens(matrix, options)
  const expected = expectedRuns(matrix, options)
  const attempted = new Set()
  let configs = planConfigs(matrix, options)
  mkdirSync(SWEEP_DIR, { recursive: true })
  if (configs.some((config) => config.step)) requireSkillForwarding()

  while (configs.length) {
    const runs = configs.flatMap((config) => expected.map((key) => ({ config, key })))
    await pool(runs, options.parallel, (run) => executeRun(matrix, options, run))
    configs.forEach((config) => attempted.add(config.id))
    const decisions = decideAll(matrix, collectRecords(matrix, [{ id: BASELINE_ID }, ...matrix.arms], expected, options.tag), expected)
    configs = planConfigs(matrix, { ...options, decisions, attempted })
    if (configs.some((config) => config.step)) requireSkillForwarding()
  }
}

function requireTokens(matrix, options) {
  for (const flag of ['token', 'grade-token']) {
    if (!matrix.tokens[options[flag]]) throw new Error('--' + flag + ' must be one of ' + Object.keys(matrix.tokens).join(', '))
  }
}

function requireSkillForwarding() {
  if (!SKILL_FORWARDS_MODELS.test(readFileSync(SKILL_PATH, 'utf8'))) {
    throw new Error('the research skill does not forward "models" yet: an arm would silently run as the baseline')
  }
}

async function executeRun(matrix, options, { config, key }) {
  const runId = runIdOf(options.tag, config.id, key.case, key.trial)
  if (!existsSync(join(MILESTONE, 'runs', runId, 'meta.json'))) await launch(matrix, options, config, key, runId)
  if (!existsSync(join(gradesDirOf(runId), 'claims.json'))) await grade(matrix, options, key, runId)
}

async function launch(matrix, options, config, key, runId) {
  seedWorkspaceConfig(runId, config)
  const args = [join(MILESTONE, 'run.mjs'), 'research', '--case', key.case, '--size', key.size, '--panel', String(matrix.panel), '--token', options.token, '--run', runId]
  logRun('[' + options.token + '] run ' + runId + ' (' + describe(config) + '; workspace config ' + JSON.stringify(workspaceConfig(config)) + '): ' + shown('node', args))
  await spawnLogged('node', args, join(SWEEP_DIR, 'logs', runId + '.run.log'))
}

function workspaceConfig(config) {
  return config.step ? { models: overrideOf(config) } : {}
}

function seedWorkspaceConfig(runId, config) {
  const dir = join(tmpdir(), 'deep-research-milestone', runId, 'ws', '.claude')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'deep-research.json'), JSON.stringify(workspaceConfig(config)) + '\n')
}

async function grade(matrix, options, key, runId) {
  const researchDir = join(MILESTONE, 'runs', runId, 'research')
  const slug = existsSync(researchDir) ? readdirSync(researchDir)[0] : null
  if (!slug) return
  const judge = join(SWEEP_DIR, 'judge')
  mkdirSync(join(judge, 'home'), { recursive: true })
  mkdirSync(join(judge, 'cfg'), { recursive: true })
  const command = [
    'source ' + join(MILESTONE, 'with-token.zsh'), 'cd ' + judge,
    'ITEM=' + matrix.tokens[options['grade-token']] + ' EVAL_HOME=' + join(judge, 'home') + ' EVAL_CFG=' + join(judge, 'cfg') + ' PANEL=0 run_eval node ' +
      [join(MILESTONE, 'grade-run.mjs'), join(researchDir, slug, 'report.html'), '--case', key.case, '--out', gradesDirOf(runId), '--seed', runId, '--skip-links'].join(' '),
  ].join('; ')
  if (!SAFE_PATH.test(judge)) throw new Error('unsafe path for a shell command: ' + judge)
  logRun('[' + options['grade-token'] + '] grade ' + runId + ': ' + shown('zsh', ['-lic', "'" + command + "'"]))
  await spawnLogged('zsh', ['-lic', command], join(SWEEP_DIR, 'logs', runId + '.grade.log'))
}

function logRun(line) {
  mkdirSync(SWEEP_DIR, { recursive: true })
  if (!existsSync(RUNS_LOG)) writeFileSync(RUNS_LOG, '# deep-research model sweep (plan step 9): run log\n\nEach line is written by sweep.mjs before the command starts.\n\n')
  appendFileSync(RUNS_LOG, '- ' + new Date().toISOString() + ' ' + line + '\n')
}

function shown(command, args) {
  return '`' + [command, ...args].join(' ') + '`'
}

function spawnLogged(command, args, logPath) {
  mkdirSync(dirname(logPath), { recursive: true })
  const log = openSync(logPath, 'a')
  return new Promise((done) => {
    spawn(command, args, { stdio: ['ignore', log, log] }).on('close', (code) => {
      closeSync(log)
      done(code)
    })
  })
}

async function pool(items, size, worker) {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await worker(items[next++])
  }))
}

// ---------------------------------------------------------------------------------------------------------------------
// Entry

function parseArgs(argv, matrix) {
  const options = { tag: DEFAULT_TAG, trials: matrix.trials, parallel: 1 }
  const flags = { '--dry-run': 'dryRun', '--report': 'report', '--ignore-ladder': 'ignoreLadder' }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (flags[arg]) options[flags[arg]] = true
    else if (arg === '--arms') options.arms = argv[++i].split(',')
    else if (arg === '--cases') options.cases = argv[++i].split(',')
    else if (arg === '--size') options.size = argv[++i]
    else if (arg === '--k') options.trials = Number(argv[++i])
    else if (arg === '--parallel') options.parallel = Number(argv[++i])
    else if (arg === '--tag') options.tag = argv[++i]
    else if (arg === '--token') options.token = argv[++i]
    else if (arg === '--grade-token') options['grade-token'] = argv[++i]
    else throw new Error('unknown argument: ' + arg + ' (see the header of sweep.mjs)')
  }
  const known = new Set(matrix.arms.map((arm) => arm.id))
  const unknownArm = (options.arms ?? []).find((id) => !known.has(id))
  if (unknownArm) throw new Error('unknown arm: ' + unknownArm)
  return options
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function safely(read) {
  try { return read() } catch { return null }
}

async function main() {
  const matrix = readJson(MATRIX_PATH)
  const options = parseArgs(process.argv.slice(2), matrix)
  const workflowSource = readFileSync(WORKFLOW_PATH, 'utf8')
  const drift = validateMatrix(matrix, workflowSource)
  if (drift.length && !options.dryRun) throw new Error('model-matrix.json is out of date: ' + drift.join('; '))

  if (options.dryRun) return console.log(renderPlan(matrix, options, workflowSource))
  if (!options.report) await runSweep(matrix, options)

  const expected = expectedRuns(matrix, options)
  const records = collectRecords(matrix, [{ id: BASELINE_ID }, ...matrix.arms], expected, options.tag)
  const present = Object.fromEntries(Object.entries(records).filter(([, rows]) => rows.some((row) => row.invalid !== 'no run')))
  const decisions = decideAll(matrix, present, expected)
  const report = renderReport(matrix, present, decisions, options.tag)
  console.log(report)
  if (!Object.keys(present).length) return
  mkdirSync(SWEEP_DIR, { recursive: true })
  writeFileSync(join(SWEEP_DIR, 'report-' + options.tag + '.md'), report + '\n')
  writeFileSync(join(SWEEP_DIR, 'results-' + options.tag + '.json'), JSON.stringify({ records: present, decisions }, null, 1) + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(error.message + '\n')
    process.exit(2)
  })
}
