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
// Put together here, so that no push protection takes this file for a leak.
const SECRET = ['xoxb', '0'.repeat(12), 'abcdefghijklmnopqrstuvwx'].join('-')
const MERGE = 'a'.repeat(40)
const OLDER = 'b'.repeat(40)
const TMPDIR = tmpdir()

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
  ['a GitHub runner whose folder is named like one in the repository', 'file:///home/runner/work/app/app/package-lock.json', 'package-lock.json'],
]) {
  test(`OSV-Scanner's absolute path from ${where} is read as the path in the repository`, () => {
    review.commit({ 'package-lock.json': '{}', 'apps/web/package-lock.json': '{}', 'app/package-lock.json': '{}' })
    commitWorkflow('uses: google/osv-scanner-action/.github/workflows/osv-scanner-reusable.yml@v2')
    answerWith([run(), ...artifact('OSV Scanner SARIF file', sarif('osv-scanner').replaceAll('file:///src/package-lock.json', uri))])
    const skipped = [{ path: lockfile, reason: 'lockfile' }]

    assert.deepEqual(scan('src/a.ts', { skipped }).scanners[0].findings, [{ rule: 'CVE-2020-7598', severity: 'medium', path: lockfile, line: null }])
  })
}

for (const [shape, text, outcome] of [
  ['a readable report', (report) => report, /"rule": "slack-bot-token"/],
  ['a report cut in the middle', (report) => report.slice(0, report.lastIndexOf(SECRET) + SECRET.length), /no readable SARIF artifact/],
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
  answerWith([...analysis(MERGE), alerts([{ tool: 'zizmor', rule: 'zizmor/artipacked', severity: 'medium', path: WORKFLOW, line: 3 }, { tool: 'CodeQL', rule: 'js/xss', severity: 'high', path: WORKFLOW, line: 1 }])])

  const [result] = scan(WORKFLOW, {}, '--pr', '12').scanners

  assert.deepEqual([result.source, result.findings], ['code scanning', [{ rule: 'zizmor/artipacked', severity: 'medium', path: WORKFLOW, line: 3 }]])
})

test('alerts of an older commit do not stand in for the reviewed one', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  const outdated = alerts([{ tool: 'zizmor', rule: 'zizmor/artipacked', severity: 'medium', path: WORKFLOW, line: 3 }])
  answerWith([...analysis(MERGE, OLDER), outdated, run(), jobs([{ name: 'zizmor', conclusion: 'success' }])])

  assert.equal(scan(WORKFLOW, {}, '--pr', '12').scanners[0].state, 'job')
})

test('an alert of an unknown shape is not read as a clean result', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([...analysis(MERGE), alerts([{ tool: 'zizmor' }])])

  const [{ state, reason }] = scan(WORKFLOW, {}, '--pr', '12').scanners

  assert.equal(state, 'skipped')
  assert.match(reason, /unexpected answer/)
})

test('without a readable report the outcome of the scanner\'s own step is given, and why it was not read', () => {
  commitWorkflow('uses: gitleaks/gitleaks-action@v2')
  const steps = [{ name: 'Run gitleaks/gitleaks-action@v2', conclusion: 'success' }, { name: 'Run tests', conclusion: 'failure' }]
  answerWith([{ to: 'code-scanning', exit: 1, error: 'gh: You are not authorized (HTTP 403)' }, run('failure'), jobs([{ name: 'checks', conclusion: 'failure', steps }])])

  assert.deepEqual(scan('src/a.ts').scanners, [
    { tool: 'Gitleaks', state: 'job', conclusion: 'success', reason: 'code scanning: HTTP 403; no readable SARIF artifact' },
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

test('one failed job of a scanner outweighs its passed ones', () => {
  commitWorkflow('uses: google/osv-scanner-action@v2')
  answerWith([run('failure'), jobs([{ name: 'osv-scanner (web)', conclusion: 'success' }, { name: 'osv-scanner (api)', conclusion: 'failure' }, { name: 'tests', conclusion: 'success' }])])

  assert.equal(scan().scanners[0].conclusion, 'failure')
})

test('the failure of another job of the workflow is not the scanner\'s', () => {
  commitWorkflow('uses: google/osv-scanner-action@v2')
  answerWith([run('failure'), jobs([{ name: 'osv-scanner', conclusion: 'success' }, { name: 'tests', conclusion: 'failure' }])])

  assert.equal(scan().scanners[0].conclusion, 'success')
})

test('the branch of a fork is not looked up among the branches of this repository', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  review.answerGh([
    { to: 'pr view', out: { number: 12, headRefName: 'main', isCrossRepository: true } },
    { to: 'runs?head_sha', out: { workflow_runs: [] } },
    { to: 'runs?branch=main', out: { workflow_runs: [workflowRun('failure', 'completed', OLDER)] } },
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
  answerWith([{ to: 'runs?head_sha', out: { workflow_runs: [] } }, { to: 'runs?branch=main', out: { workflow_runs: [workflowRun('failure', 'completed', OLDER)] } }])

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

test('uncommitted changes are not matched with a result of the commit under them', () => {
  commitWorkflow('uses: zizmorcore/zizmor-action@v1')
  answerWith([run(), ...artifact('zizmor.sarif', sarif('zizmor'))])

  assert.equal(scan(WORKFLOW, { diff_args: ['HEAD'] }).scanners[0].state, 'skipped')
})

function commitWorkflow(text) {
  review.commit({ [WORKFLOW]: text })
}

function answerWith(answers) {
  review.answerGh([...answers, { to: 'pr view', out: { number: 12, headRefName: 'main', isCrossRepository: false } }])
}

function run(conclusion = 'success', status = 'completed') {
  return { to: 'runs?head_sha', out: { workflow_runs: [workflowRun(conclusion, status, headCommit())] } }
}

function workflowRun(conclusion, status, commit) {
  return { id: 7, path: WORKFLOW, status, conclusion, created_at: '2026-12-28T03:00:00Z', head_sha: commit }
}

function artifact(name, text, download = { files: { 'results.sarif': text } }) {
  return [
    { to: 'runs/7/artifacts', out: { artifacts: [{ name, expired: false, size_in_bytes: text.length }] } },
    { to: `run download 7 --name=${name}`, ...download },
  ]
}

function jobs(list) {
  return { to: 'runs/7/jobs', out: { jobs: list } }
}

function analysis(commit, parent = headCommit()) {
  return [
    { to: 'code-scanning/analyses?ref=refs%2Fpull%2F12%2Fmerge', out: [{ commit_sha: commit, error: '', created_at: '2026-12-28T03:00:00Z', tool: { name: 'zizmor' } }] },
    { to: `git/commits/${commit}`, out: { parents: [{ sha: parent }] } },
  ]
}

function alerts(list) {
  return { to: 'code-scanning/alerts', out: list.map((alert) => JSON.stringify(alert)).join('\n') }
}

function sarif(tool) {
  return readFileSync(join(TESTS, 'sarif', `${tool}.sarif`), 'utf8')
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
