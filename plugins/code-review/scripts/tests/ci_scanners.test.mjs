import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createReview } from './review_fixture.mjs'

const TESTS = dirname(fileURLToPath(import.meta.url))
const WORKFLOW = '.github/workflows/security.yml'
const NIGHTLY = '.github/workflows/nightly.yml'
// Put together here, so that no push protection takes this file for a leak.
const SECRET = ['xoxb', '0'.repeat(12), 'abcdefghijklmnopqrstuvwx'].join('-')
const MERGE = 'a'.repeat(40)
const OLDER = 'b'.repeat(40)
const TMPDIR = tmpdir()

const ALERT = { tool: 'zizmor', rule: 'zizmor/artipacked', severity: 'medium', path: WORKFLOW, line: 3 }

let review

beforeEach(() => {
  review = createReview()
})

afterEach(() => {
  process.env.TMPDIR = TMPDIR
  review.remove()
})

test('a project whose workflows run none of the scanners gets no result', () => {
  commitWorkflow('steps:\n  - uses: actions/checkout@v4 # zizmor: ignore[unpinned-uses]\n')

  assert.deepEqual(scan(), { scanners: [] })
})

test('a SARIF artifact of the reviewed commit gives rule, severity, path and line', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([run(), ...artifact('zizmor.sarif', sarif('zizmor'))])

  assert.deepEqual(scan('.github/workflows/ci.yml').scanners, [{
    tool: 'zizmor',
    state: 'read',
    source: 'artifact',
    findings: [
      { rule: 'zizmor/artipacked', severity: 'medium', path: '.github/workflows/ci.yml', line: 7 },
      { rule: 'zizmor/excessive-permissions', severity: 'medium', path: '.github/workflows/ci.yml', line: 4 },
    ],
    elsewhere: 0,
  }])
})

test('a hit in a file the change does not touch is only counted', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([run(), ...artifact('zizmor.sarif', sarif('zizmor'))])

  const [{ findings, elsewhere }] = scan('src/a.ts').scanners

  assert.deepEqual([findings, elsewhere], [[], 2])
})

for (const [where, uri, lockfile] of [
  ['a container', 'file:///src/package-lock.json', 'package-lock.json'],
  ['a container, for a nested lockfile', 'file:///src/apps/web/package-lock.json', 'apps/web/package-lock.json'],
  ['an unknown folder', 'file:///work/apps/web/package-lock.json', 'apps/web/package-lock.json'],
  ['a GitHub runner whose folder is named like one in the repository', 'file:///home/runner/work/app/app/package-lock.json', 'package-lock.json'],
]) {
  test(`OSV-Scanner's absolute path from ${where} is read as the path in the repository`, () => {
    review.commit({ 'package-lock.json': '{}', 'apps/web/package-lock.json': '{}', 'app/package-lock.json': '{}', 'src/package-lock.json': '{}' })
    commitWorkflow('uses: google/osv-scanner-action/.github/workflows/osv-scanner-reusable.yml@v2')
    answerWith([run(), ...artifact('OSV Scanner SARIF file', sarif('osv-scanner').replaceAll('file:///src/package-lock.json', uri))])
    const skipped = [{ path: lockfile, reason: 'lockfile' }]

    assert.deepEqual(scan('src/a.ts', { skipped }).scanners[0].findings, [{ rule: 'CVE-2020-7598', severity: 'medium', path: lockfile, line: null }])
  })
}

for (const [shape, text, outcome] of [
  ['a readable report', (report) => report, /"rule": "slack-bot-token"/],
  ['a report cut in the middle', (report) => report.slice(0, report.lastIndexOf(SECRET) + SECRET.length), /a SARIF artifact could not be read/],
]) {
  test(`a secret Gitleaks found is nowhere in the output of ${shape}`, () => {
    commitWorkflow('uses: gitleaks/gitleaks-action@v2')
    answerWith([run('failure'), ...artifact('gitleaks-results.sarif', text(sarif('gitleaks').replaceAll('__SECRET__', SECRET)))])

    const { stdout, stderr } = runScanners('src/config.ts')

    assert.match(stdout, outcome)
    for (const written of [stdout, stderr, ...contextFiles()]) assert.doesNotMatch(written, new RegExp(`${SECRET}|test@example.com`))
  })
}

test('open code scanning alerts of the merge of the pull request answer before any artifact', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([...analysis(MERGE), alerts([ALERT, { tool: 'CodeQL', rule: 'js/xss', severity: 'high', path: WORKFLOW, line: 1 }]), run(), ...artifact('zizmor.sarif', sarif('zizmor'))])

  const [result] = scan(WORKFLOW, {}, '--pr', '12').scanners

  assert.deepEqual([result.source, result.findings], ['code scanning', [{ rule: 'zizmor/artipacked', severity: 'medium', path: WORKFLOW, line: 3 }]])
})

test('alerts of an older commit do not stand in for the reviewed one', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([...analysis(MERGE, OLDER), alerts([ALERT]), run(), jobs([{ name: 'zizmor', conclusion: 'success' }])])

  assert.equal(scan(WORKFLOW, {}, '--pr', '12').scanners[0].state, 'job')
})

for (const [state, other] of [
  ['failed', { commit: MERGE, error: 'upload failed' }],
  ['read an older commit', { commit: OLDER }],
]) {
  test(`alerts are not read as complete when one of the scanner's analyses ${state}`, () => {
    commitWorkflow('uses: zizmorcore/zizmor-action@v1')
    const { commit, error = '' } = other
    answerWith([...analysis(MERGE, headCommit(), [analysisOf(commit, { error, category: 'api' })]), alerts([]), run(), jobs([{ name: 'zizmor', conclusion: 'success' }])])

    assert.equal(scan(WORKFLOW, {}, '--pr', '12').scanners[0].state, 'job')
  })
}

test('a scan of the branch itself answers for its last commit, and not for the commit before it', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  const scanned = (commit) => [
    { to: 'pr view', exit: 1 },
    { to: 'code-scanning/analyses?ref=refs%2Fheads%2Fmain', out: [analysisOf(commit)] },
    { to: `git/commits/${commit}`, out: { parents: [{ sha: OLDER }, { sha: headCommit() }] } },
    alerts([ALERT]),
    { to: 'runs?head_sha', out: { workflow_runs: [] } },
  ]

  review.answerGh(scanned(headCommit()))
  assert.equal(scan(WORKFLOW).scanners[0].source, 'code scanning')

  review.answerGh(scanned(MERGE))
  assert.equal(scan(WORKFLOW).scanners[0].state, 'skipped')
})

test('the pull request named for the review is the one asked about', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  review.answerGh([
    ...analysis(MERGE),
    alerts([ALERT]),
    { to: 'pr view 12', out: { number: 12, headRefName: 'main', isCrossRepository: false } },
    { to: 'runs?head_sha', out: { workflow_runs: [] } },
  ])

  assert.equal(scan(WORKFLOW, {}, '--pr', '12').scanners[0].state, 'read')
  assert.equal(scan(WORKFLOW, { stack: { current: { pr: 12 } } }).scanners[0].state, 'read')
  assert.equal(scan(WORKFLOW).scanners[0].state, 'skipped')
})

test('an expired artifact does not stand in the way of a readable one', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([run(), ...artifact('zizmor.sarif', sarif('zizmor'), undefined, [{ name: 'old.sarif', expired: true, size_in_bytes: 1 }])])

  assert.equal(scan(WORKFLOW).scanners[0].state, 'read')
})

for (const [amount, others] of [
  ['six reports', Array.from({ length: 5 }, () => ({ name: 'zizmor.sarif', expired: false, size_in_bytes: 1 }))],
  ['a report over 20 MB', [{ name: 'large.sarif', expired: false, size_in_bytes: 20_000_001 }]],
]) {
  test(`${amount} are not downloaded, and not read as clean`, () => {
    commitWorkflow('uses: zizmorcore/zizmor-action@v1')
    answerWith([run(), ...artifact('zizmor.sarif', sarif('zizmor'), undefined, others)])

    assert.match(scan(WORKFLOW).scanners[0].reason, /too many or too large/)
  })
}

test('the only job of the workflow is the scanner\'s, whatever its name', () => {
  commitWorkflow('run: zizmor .')
  answerWith([run('failure'), jobs([{ name: 'audit', conclusion: 'failure' }])])
  assert.equal(scan(WORKFLOW).scanners[0].conclusion, 'failure')

  answerWith([run('failure'), jobs([{ name: 'audit', conclusion: 'failure' }, { name: 'tests', conclusion: 'failure' }])])
  assert.equal(scan(WORKFLOW).scanners[0].state, 'skipped')
})

test('the run of another workflow is not the scanner\'s', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  const other = { ...workflowRun('success', 'completed', headCommit()), path: '.github/workflows/tests.yml' }
  answerWith([{ to: 'runs?head_sha', out: { workflow_runs: [other] } }, ...artifact('zizmor.sarif', sarif('zizmor'))])

  assert.match(scan(WORKFLOW).scanners[0].reason, /no run for this commit/)
})

test('one unreadable report makes the readable one beside it no clean result', () => {
  commitWorkflow('uses: gitleaks/gitleaks-action@v2')
  const files = { 'web.sarif': cleanSarif('gitleaks'), 'api.sarif': sarif('gitleaks').slice(0, -50) }
  answerWith([run(), ...artifact('gitleaks.sarif', '', { files })])

  assert.match(scan('src/config.ts').scanners[0].reason, /could not be read/)
})

test('a report with malformed rules still gives its findings', () => {
  commitWorkflow('uses: gitleaks/gitleaks-action@v2')
  const report = JSON.parse(sarif('gitleaks'))
  report.runs[0].tool.driver.rules = {}
  answerWith([run('failure'), ...artifact('gitleaks.sarif', JSON.stringify(report))])

  assert.equal(scan('src/config.ts').scanners[0].findings[0].rule, 'slack-bot-token')
})

for (const [score, severity] of [['9.0', 'critical'], ['7.0', 'high'], ['6.9', 'medium'], ['4.0', 'medium'], ['3.9', 'low']]) {
  test(`a security score of ${score} is ${severity}`, () => {
    review.commit({ 'package-lock.json': '{}' })
    commitWorkflow('uses: google/osv-scanner-action@v2')
    const report = JSON.parse(sarif('osv-scanner'))
    for (const rule of report.runs[0].tool.driver.rules) rule.properties = { 'security-severity': score }
    answerWith([run(), ...artifact('osv.sarif', JSON.stringify(report))])

    assert.equal(scan('package-lock.json').scanners[0].findings[0].severity, severity)
  })
}

test('an alert of an unknown shape is not read as a clean result', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([...analysis(MERGE), alerts([{ tool: 'zizmor' }]), run()])

  const [{ state, reason }] = scan(WORKFLOW, {}, '--pr', '12').scanners

  assert.equal(state, 'skipped')
  assert.match(reason, /unexpected answer/)
})

test('without a readable report the outcome of the job that runs the scanner is given, and why it was not read', () => {
  commitWorkflow('uses: gitleaks/gitleaks-action@v2')
  const steps = [{ name: 'Install gitleaks', conclusion: 'success' }, { name: 'Scan', conclusion: 'failure' }]
  answerWith([{ to: 'code-scanning', exit: 1, error: 'gh: You are not authorized (HTTP 403)' }, run('failure'), jobs([{ name: 'checks', conclusion: 'failure', steps }, { name: 'tests', conclusion: 'cancelled', steps: [] }])])

  assert.deepEqual(scan('src/a.ts').scanners, [
    { tool: 'Gitleaks', state: 'job', conclusion: 'failure', reason: 'code scanning: HTTP 403; no readable SARIF artifact' },
  ])
})

test('an artifact that cannot be downloaded is not read as a clean result', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([run(), ...artifact('zizmor.sarif', sarif('zizmor'), { exit: 1 })])

  assert.match(scan(WORKFLOW).scanners[0].reason, /could not be downloaded/)
})

test('a downloaded report is not left on the machine', () => {
  commitWorkflow('uses: gitleaks/gitleaks-action@v2')
  answerWith([run('failure'), ...artifact('gitleaks-results.sarif', sarif('gitleaks'))])
  const temporary = join(review.root, 'tmp')
  mkdirSync(temporary)

  process.env.TMPDIR = temporary
  runScanners('src/config.ts')

  assert.deepEqual(readdirSync(temporary), [])
})

test('a rule name that could hold copied text is not repeated', () => {
  commitWorkflow('uses: gitleaks/gitleaks-action@v2')
  answerWith([run('failure'), ...artifact('gitleaks-results.sarif', sarif('gitleaks').replaceAll('slack-bot-token', 'password is hunter2'))])

  assert.equal(scan('src/config.ts').scanners[0].findings[0].rule, 'unnamed rule')
})

test('the report of another tool is not read as a clean result', () => {
  commitWorkflow('uses: gitleaks/gitleaks-action@v2')
  answerWith([run(), ...artifact('results.sarif', sarif('zizmor'))])

  assert.match(scan(WORKFLOW).scanners[0].reason, /no readable SARIF artifact/)
})

test('a job of a scanner that did not finish outweighs its passed ones', () => {
  commitWorkflow('uses: google/osv-scanner-action@v2')
  answerWith([run('failure'), jobs([{ name: 'osv-scanner (docs)', conclusion: 'skipped' }, { name: 'osv-scanner (web)', conclusion: 'success' }, { name: 'osv-scanner (api)', conclusion: 'timed_out' }])])

  assert.equal(scan().scanners[0].conclusion, 'timed_out')
})

for (const conclusion of ['timed_out', 'failure']) {
  test(`a clean report beside a scanner job that ended with ${conclusion} is not read as clean`, () => {
    commitWorkflow('uses: gitleaks/gitleaks-action@v2')
    answerWith([run('failure'), ...artifact('gitleaks.sarif', cleanSarif('gitleaks')), jobs([{ name: 'gitleaks (web)', conclusion: 'success' }, { name: 'gitleaks (api)', conclusion }])])

    const [{ state, conclusion: shown }] = scan().scanners

    assert.deepEqual([state, shown], ['job', conclusion])
  })
}

test('the hit of one scanner job does not account for the failure of another', () => {
  commitWorkflow('uses: gitleaks/gitleaks-action@v2')
  const failed = [{ name: 'gitleaks (web)', conclusion: 'failure' }, { name: 'gitleaks (api)', conclusion: 'failure' }]
  answerWith([run('failure'), ...artifact('gitleaks.sarif', sarif('gitleaks')), jobs(failed)])
  assert.equal(scan('src/a.ts').scanners[0].state, 'job')

  answerWith([run('failure'), ...artifact('gitleaks.sarif', sarif('gitleaks')), jobs([{ ...failed[0], conclusion: 'success' }, failed[1]])])
  assert.equal(scan('src/a.ts').scanners[0].state, 'job')

  answerWith([run('failure'), ...artifact('gitleaks.sarif', '', { files: { 'web.sarif': sarif('gitleaks'), 'api.sarif': sarif('gitleaks') } }), jobs(failed)])
  assert.equal(scan('src/a.ts').scanners[0].state, 'read')
})

test('alerts account for a failed job only when its analysis has results', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  const stateWith = (hits) => {
    answerWith([...analysis(MERGE, headCommit(), [analysisOf(MERGE, { category: 'api', results_count: hits })]), alerts([]), run('failure'), jobs([{ name: 'zizmor', conclusion: 'failure' }])])
    return scan(WORKFLOW, {}, '--pr', '12').scanners[0].state
  }

  assert.deepEqual([stateWith(0), stateWith(1)], ['job', 'read'])
})

test('the findings of a scanner that fails its job on a hit are listed', () => {
  commitWorkflow('uses: gitleaks/gitleaks-action@v2')
  answerWith([run('failure'), ...artifact('gitleaks.sarif', sarif('gitleaks')), jobs([{ name: 'gitleaks', conclusion: 'failure' }])])

  assert.equal(scan('src/config.ts').scanners[0].findings.length, 1)
})

test('alerts uploaded while the scanner still runs are not read as complete', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([...analysis(MERGE), alerts([]), run(null, 'in_progress')])

  assert.equal(scan(WORKFLOW, {}, '--pr', '12').scanners[0].reason, 'still running on this commit')
})

test('alerts beside a scanner job that did not finish are not read as complete', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([...analysis(MERGE), alerts([]), run('cancelled'), jobs([{ name: 'zizmor (web)', conclusion: 'success' }, { name: 'zizmor (api)', conclusion: 'cancelled' }])])

  assert.equal(scan(WORKFLOW, {}, '--pr', '12').scanners[0].conclusion, 'cancelled')
})

for (const [list, reason] of [['artifacts', /list of artifacts could not be read/], ['jobs', /list of jobs could not be read/]]) {
  test(`a clean report is not read as complete when the ${list} of a second workflow cannot be listed`, () => {
    commitWorkflow('uses: gitleaks/gitleaks-action@v2')
    review.commit({ [NIGHTLY]: 'uses: gitleaks/gitleaks-action@v2' })
    const nightly = { ...workflowRun('success', 'completed', headCommit()), id: 8, path: NIGHTLY }
    const both = { to: 'runs?head_sha', out: { workflow_runs: [workflowRun('success', 'completed', headCommit()), nightly] } }
    answerWith([both, { to: `runs/8/${list}`, exit: 1, error: 'gh: Bad Gateway (HTTP 502)' }, ...artifact('gitleaks.sarif', cleanSarif('gitleaks'))])

    const [result] = scan().scanners

    assert.notEqual(result.state, 'read')
    assert.match(result.reason, reason)
  })
}

test('the failure of another job of the workflow is not the scanner\'s', () => {
  commitWorkflow('uses: google/osv-scanner-action@v2')
  answerWith([run('failure'), jobs([{ name: 'osv-scanner', conclusion: 'success' }, { name: 'tests', conclusion: 'failure' }])])

  assert.equal(scan().scanners[0].conclusion, 'success')
})

test('the branch of a fork is not looked up among the branches of this repository', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  review.answerGh([
    { to: 'pr view', out: { number: 12, headRefName: 'main', isCrossRepository: true } },
    ...olderRunOnly(),
  ])

  assert.equal(scan(WORKFLOW).scanners[0].state, 'skipped')
})

test('a scanner still running on the commit is not read as clean', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([run(null, 'in_progress')])

  assert.deepEqual(scan(WORKFLOW).scanners, [{ tool: 'zizmor', state: 'skipped', reason: 'still running on this commit' }])
})

test('a result for another commit of the branch is stale and lists nothing', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith(olderRunOnly())

  assert.deepEqual(scan(WORKFLOW).scanners, [{ tool: 'zizmor', state: 'stale', commit: OLDER, conclusion: 'failure' }])
})

test('without an answer from GitHub every scanner is skipped with the reason', () => {
  commitWorkflow('steps:\n  - uses: gitleaks/gitleaks-action@v2\n  - uses: zizmorcore/zizmor-action@v1\n')
  answerWith([{ to: '', exit: 1, error: 'gh: Not Found (HTTP 404)' }])

  assert.deepEqual(scan(WORKFLOW).scanners.map(({ tool, reason }) => [tool, reason]), [
    ['Gitleaks', 'code scanning: HTTP 404; workflow runs: HTTP 404'],
    ['zizmor', 'code scanning: HTTP 404; workflow runs: HTTP 404'],
  ])
})

test('uncommitted edits under review are not matched with a result of the commit under them', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([run(), ...artifact('zizmor.sarif', sarif('zizmor'))])
  review.write({ [WORKFLOW]: 'uses: zizmorcore/zizmor-action@v2' })
  const stateOf = (diffArgs, path = WORKFLOW) => scan(path, { diff_args: diffArgs }).scanners[0].state

  assert.deepEqual([stateOf(['HEAD']), stateOf(['main']), stateOf(null)], ['skipped', 'skipped', 'skipped'])
  assert.deepEqual([stateOf(['main..HEAD']), stateOf(['main'], 'src/a.ts')], ['read', 'read'])
})

function commitWorkflow(text) {
  review.commit({ [WORKFLOW]: text })
}

function answerWith(answers) {
  review.answerGh([
    ...answers,
    { to: 'pr view', out: { number: 12, headRefName: 'main', isCrossRepository: false } },
    { to: 'runs?head_sha', out: { workflow_runs: [] } },
    { to: '/artifacts', out: { artifacts: [] } },
    { to: '/jobs', out: { jobs: [] } },
  ])
}

function run(conclusion = 'success', status = 'completed') {
  return { to: 'runs?head_sha', out: { workflow_runs: [workflowRun(conclusion, status, headCommit())] } }
}

function olderRunOnly() {
  return [
    { to: 'runs?head_sha', out: { workflow_runs: [] } },
    { to: 'runs?branch=main', out: { workflow_runs: [workflowRun('failure', 'completed', OLDER)] } },
  ]
}

function workflowRun(conclusion, status, commit) {
  return { id: 7, path: WORKFLOW, status, conclusion, created_at: '2026-12-28T03:00:00Z', head_sha: commit }
}

function artifact(name, text, download = { files: { 'results.sarif': text } }, others = []) {
  return [
    { to: 'runs/7/artifacts', out: { artifacts: [{ name, expired: false, size_in_bytes: text.length }, ...others] } },
    { to: `run download 7 --name=${name}`, ...download },
  ]
}

function jobs(list) {
  return { to: 'runs/7/jobs', out: { jobs: list } }
}

function analysis(commit, parent = headCommit(), others = []) {
  return [
    { to: 'code-scanning/analyses?ref=refs%2Fpull%2F12%2Fmerge', out: [analysisOf(commit), ...others] },
    { to: `git/commits/${commit}`, out: { parents: [{ sha: OLDER }, { sha: parent }] } },
  ]
}

function analysisOf(commit, overrides) {
  return { commit_sha: commit, error: '', category: 'web', created_at: '2026-12-28T03:00:00Z', tool: { name: 'zizmor' }, ...overrides }
}

function alerts(list) {
  return { to: 'code-scanning/alerts', out: list.map((alert) => JSON.stringify(alert)).join('\n') }
}

function sarif(tool) {
  return readFileSync(join(TESTS, 'sarif', `${tool}.sarif`), 'utf8')
}

function cleanSarif(tool) {
  return JSON.stringify({ runs: [{ tool: { driver: { name: tool } }, results: [] }] })
}

function headCommit() {
  return review.git('rev-parse', 'HEAD').trim()
}

function scan(...args) {
  const { stdout, stderr } = runScanners(...args)
  assert.equal(stderr, '')
  assert.deepEqual(JSON.parse(readFileSync(join(review.context, 'ci-scanners.json'), 'utf8')), JSON.parse(stdout))
  return JSON.parse(stdout)
}

function runScanners(path = 'src/a.ts', overrides = {}, ...args) {
  review.writeScope({ security: [path] }, overrides)
  return spawnSync('node', [join(TESTS, '..', 'ci_scanners.mjs'), '--context', review.context, ...args], { encoding: 'utf8' })
}

function contextFiles() {
  return readdirSync(review.context).map((name) => readFileSync(join(review.context, name), 'utf8'))
}
