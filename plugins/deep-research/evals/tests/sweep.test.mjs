import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { decideArm, expectedRuns, mulberry32, planConfigs, problemCount, runRecord, validateMatrix } from '../sweep.mjs'

const EVALS = join(dirname(fileURLToPath(import.meta.url)), '..')
const matrix = JSON.parse(readFileSync(join(EVALS, 'model-matrix.json'), 'utf8'))
const workflowSource = readFileSync(join(EVALS, '..', 'workflows', 'deep-research.js'), 'utf8')

const RULE = { ciLevel: 0.95, bootstrapResamples: 2000, qualityMargin: -0.05, maxProblemsIncrease: 1 }
const EXPECTED = ['small', 'medium'].flatMap((name) => [1, 2, 3].map((trial) => ({ case: name, trial })))

const run = (key, overrides = {}) => ({ ...key, invalid: null, coverage: 0.8, accuracy: 0.625, problems: 1, cost: 10, wallMin: 15, ...overrides })
const runs = (overridesOf = () => ({})) => EXPECTED.map((key, index) => run(key, overridesOf(key, index)))
const decide = (arm, baseline = runs()) => decideArm({ baseline, arm, expected: EXPECTED, rule: RULE, rng: mulberry32(7) })

describe('the decision rule for a cheaper setting', () => {
  test('accepts an arm whose quality delta stays above the margin and whose cost drops', () => {
    const arm = runs(() => ({ accuracy: 0.59375, cost: 6 }))

    const decision = decide(arm)

    assert.equal(decision.verdict, 'accept')
    assert.equal(decision.accuracy.lo, -0.03125)
    assert.equal(decision.cost.delta, -4)
    assert.equal(decision.cost.pct, -0.4)
  })

  test('rejects an arm whose accuracy delta falls below the margin', () => {
    const arm = runs(() => ({ accuracy: 0.375, cost: 6 }))

    const decision = decide(arm)

    assert.equal(decision.verdict, 'reject')
    assert.equal(decision.reasons.length, 1)
    assert.match(decision.reasons[0], /^accuracy CI lower bound -0\.250/)
  })

  test('rejects an arm whose point estimate is above the margin but whose CI reaches below it', () => {
    const accuracies = [0.75, 0.75, 0.125]
    const arm = runs((key) => ({ accuracy: accuracies[key.trial - 1], cost: 6 }))
    const baseline = runs(() => ({ accuracy: 0.5 }))

    const decision = decide(arm, baseline)

    assert.equal(decision.accuracy.delta, 1 / 24)
    assert.ok(decision.accuracy.lo < RULE.qualityMargin)
    assert.equal(decision.verdict, 'reject')
  })

  test('rejects an arm of equal quality whose cost does not drop', () => {
    const arm = runs(() => ({ cost: 10 }))

    const decision = decide(arm)

    assert.equal(decision.verdict, 'reject')
    assert.match(decision.reasons[0], /^cost does not drop/)
  })

  test('rejects an arm that adds more code-metric problems than the rule allows', () => {
    const arm = runs(() => ({ problems: 3, cost: 6 }))

    const decision = decide(arm)

    assert.equal(decision.verdict, 'reject')
    assert.match(decision.reasons[0], /^code-metric problems rise by 2\.000/)
  })

  test('reports an arm as incomplete, never accepted, when one of its runs is invalid', () => {
    const arm = runs((key) => ({ cost: 6, invalid: key.case === 'medium' && key.trial === 2 ? 'resolved models differ from the arm' : null }))

    const decision = decide(arm)

    assert.equal(decision.verdict, 'incomplete')
    assert.deepEqual(decision.reasons, ['arm medium t2: resolved models differ from the arm'])
  })

  test('reports an arm as incomplete when the baseline lacks a run', () => {
    const arm = runs(() => ({ cost: 6 }))
    const baseline = runs().slice(1)

    const decision = decide(arm, baseline)

    assert.equal(decision.verdict, 'incomplete')
    assert.deepEqual(decision.reasons, ['baseline small t1: no run'])
  })
})

describe('turning a graded run into a record', () => {
  const key = { case: 'small', trial: 1 }
  const expectedModels = { synth: { model: 'sonnet', effort: 'high' } }
  const finished = {
    key,
    meta: { exit_code: 0, wall_ms: 600000 },
    metrics: { result: { cost_usd: 4.5, modelUsage: { 'claude-sonnet-5-5': { costUSD: 3, outputTokens: 1000 }, 'claude-haiku-5-5': { costUSD: 1.5, outputTokens: 400 } } } },
    summary: { criteria_passed: '6/10', accuracy_checkable: 0.75, code: { problems: ['unresolved-citation:[1]', 'truncated:ends-mid-sentence'], htmlCitations: { unresolved: [] } } },
    state: { method: { models: expectedModels } },
    hasReport: true,
    expectedModels,
  }

  test('keeps coverage, accuracy, cost and wall time of a finished run', () => {
    const record = runRecord(finished)

    assert.deepEqual(record, {
      case: 'small',
      trial: 1,
      invalid: null,
      coverage: 0.6,
      accuracy: 0.75,
      problems: 1,
      cost: 4.5,
      wallMin: 10,
      families: { sonnet: { usd: 3, outputTokens: 1000 }, haiku: { usd: 1.5, outputTokens: 400 } },
    })
  })

  test('marks a run invalid when the workflow resolved other models than the arm asked for', () => {
    const record = runRecord({ ...finished, state: { method: { models: { synth: { model: 'opus', effort: 'high' } } } } })

    assert.equal(record.invalid, 'resolved models differ from the arm')
  })

  test('counts html citation problems from htmlCitations, not from the grade.mjs artifact', () => {
    const code = { problems: ['unresolved-citation:[1]', 'unresolved-citation:[2]', 'missing-section:sources'], htmlCitations: { unresolved: [9] } }

    assert.equal(problemCount(code), 2)
  })
})

describe('the sweep plan', () => {
  const small = { baseline: { models: {} }, arms: [{ id: 'a-effort', step: 'a', change: { effort: 'low' } }, { id: 'a-model', step: 'a', change: { model: 'haiku' }, after: 'a-effort' }] }

  test('holds a model arm back until the effort arm it follows was accepted', () => {
    assert.deepEqual(planConfigs(small).map((config) => config.id), ['baseline', 'a-effort'])
    assert.deepEqual(planConfigs(small, { decisions: { 'a-effort': { verdict: 'reject' } }, attempted: new Set(['baseline', 'a-effort']) }), [])
    assert.deepEqual(planConfigs(small, { decisions: { 'a-effort': { verdict: 'accept' } }, attempted: new Set(['baseline', 'a-effort']) }).map((config) => config.id), ['a-model'])
  })
})

describe('the runs a sweep expects', () => {
  const listed = { cases: [{ id: 'tls', size: 'small' }, { id: 'runners', size: 'medium' }] }

  test('takes the matrix cases at their own size, one run per trial', () => {
    assert.deepEqual(expectedRuns(listed, { trials: 2 }), [
      { case: 'tls', size: 'small', trial: 1 }, { case: 'tls', size: 'small', trial: 2 },
      { case: 'runners', size: 'medium', trial: 1 }, { case: 'runners', size: 'medium', trial: 2 },
    ])
  })

  test('runs a dataset case the matrix does not list at the size given', () => {
    const runs = expectedRuns(listed, { cases: ['tls', 'python-version-support'], size: 'small', trials: 1 })

    assert.deepEqual(runs, [{ case: 'tls', size: 'small', trial: 1 }, { case: 'python-version-support', size: 'small', trial: 1 }])
  })

  test('refuses a case outside the matrix when no size is given', () => {
    assert.throws(() => expectedRuns(listed, { cases: ['python-version-support'], trials: 1 }), /pass --size/)
  })
})

describe('the committed matrix', () => {
  test('has a baseline equal to STEP_MODELS and arms that each change one existing step', () => {
    assert.deepEqual(validateMatrix(matrix, workflowSource), [])
  })
})
