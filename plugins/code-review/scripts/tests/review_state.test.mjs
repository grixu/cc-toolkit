import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { createReview } from './review_fixture.mjs'

const TODAY = new Date().toISOString().slice(0, 10)

let review, checkout, context, git, commit, write

beforeEach(() => {
  review = createReview()
  ;({ checkout, context, git, commit, write } = review)
  process.env.CODE_REVIEW_STATE_DIR = join(review.root, 'state')
  commit({ 'src/a.ts': 'const a = 1\n', 'src/b.ts': 'const b = 1\n', 'src/caller.ts': 'use(a)\n' })
  git('checkout', '-qb', 'feature')
})

afterEach(() => review.remove())

test('the second review covers only the file changed since the first one', () => {
  commit({ 'src/a.ts': 'const a = 2\n', 'src/b.ts': 'const b = 2\n' })
  reviewed({ security: ['src/a.ts', 'src/b.ts'] })
  commit({ 'src/b.ts': 'const b = 3\n' })

  const { delta, scope } = secondReview({ security: ['src/a.ts', 'src/b.ts'] })

  assert.equal(delta.history, 'earlier')
  assert.deepEqual([delta.new_files, delta.total_files], [1, 2])
  assert.deepEqual(scope.lenses.active, [{ lens: 'security', files: ['src/b.ts'], context_files: ['src/a.ts'] }])
  assert.deepEqual(scope.incremental, { since: TODAY, new: 1, total: 2 })
})

test('a rebase onto a moved base makes nothing new', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed({ security: ['src/a.ts'] })
  git('checkout', '-q', 'main')
  commit({ 'src/unrelated.ts': 'moved\n' })
  git('rebase', '-q', 'main', 'feature')

  const { delta, scope } = secondReview({ security: ['src/a.ts'] })

  assert.equal(delta.new_files, 0)
  assert.deepEqual(scope.lenses.active, [])
  assert.deepEqual(scope.lenses.inactive, [{ lens: 'security', reason: `nothing new since ${TODAY}` }])
})

test('committing work that was reviewed uncommitted makes nothing new', () => {
  write({ 'src/new.ts': 'const added = 1\n', 'src/a.ts': 'const a = 2\n' })
  const lenses = { security: ['src/new.ts', 'src/a.ts'] }
  reviewed(lenses, { diff_args: ['main'] })
  commit({})

  assert.equal(deltaOf(lenses).new_files, 0)
})

test('a file one lens did not read whole is new for that lens alone', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed({ security: ['src/a.ts'], coherence: ['src/a.ts'] }, { unread: ['coherence'] })

  const { scope } = secondReview({ security: ['src/a.ts'], coherence: ['src/a.ts'] })

  assert.deepEqual(scope.lenses.active, [{ lens: 'coherence', files: ['src/a.ts'], context_files: [] }])
})

test('what an earlier review read still counts after a review that covered only new files', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed({ security: ['src/a.ts'] })
  commit({ 'src/b.ts': 'const b = 2\n' })
  secondReview({ security: ['src/a.ts', 'src/b.ts'] })
  deliver(['security'], '')
  state('save')

  assert.equal(deltaOf({ security: ['src/a.ts', 'src/b.ts'] }).new_files, 0)
})

test('an external review gets the files that are new for any lens, and is dropped when there are none', () => {
  commit({ 'src/a.ts': 'const a = 2\n', 'src/b.ts': 'const b = 2\n' })
  const lenses = { security: ['src/a.ts', 'src/b.ts'], codex: ['src/a.ts', 'src/b.ts'] }
  reviewed(lenses)
  const unchanged = secondReview(lenses).scope
  commit({ 'src/b.ts': 'const b = 3\n' })
  const changed = secondReview(lenses).scope

  assert.deepEqual(unchanged.lenses.active, [])
  assert.deepEqual(unchanged.lenses.inactive.map(({ lens }) => lens), ['security'])
  assert.deepEqual(changed.lenses.active.find(({ lens }) => lens === 'codex'), { lens: 'codex', files: ['src/b.ts'] })
})

test('a changed rule file in a subdirectory asks for a full review, an installed package does not', () => {
  commit({ 'src/a.ts': 'const a = 2\n', '.gitignore': 'node_modules\n' })
  reviewed({ security: ['src/a.ts'] })

  write({ 'node_modules/pkg/CLAUDE.md': 'rules of a package\n' })
  const afterInstall = secondReview({ security: ['src/a.ts'] })
  write({ 'src/CLAUDE.md': 'never use any\n' })
  const afterRuleChange = secondReview({ security: ['src/a.ts'] })

  assert.equal(afterInstall.delta.rules_changed, false)
  assert.equal(afterRuleChange.delta.rules_changed, true)
  assert.deepEqual(afterRuleChange.scope.lenses.active, [{ lens: 'security', files: ['src/a.ts'] }])
})

test('an open finding comes back with the lines its code moved to', () => {
  commit({ 'src/a.ts': 'const a = 2\nrun(a)\n' })
  const bullet = '- `security` · injection-sink · high · L2 — `a` reaches `run` → bind it'
  reviewed({ security: ['src/a.ts'] }, { report: `### src/a.ts\n${bullet}\n` })
  commit({ 'src/a.ts': '// one\n// two\nconst a = 2\n  run(a)\n' })

  const { earlier } = secondReview({ security: ['src/a.ts'] })

  assert.deepEqual(earlier.findings, [
    {
      path: 'src/a.ts',
      family: 'security',
      rule: 'injection-sink',
      grade: 'high',
      text: '`a` reaches `run` → bind it',
      from: TODAY,
      site: 'unchanged',
      lines: [[4, 4]],
    },
  ])
})

test('a finding whose code was edited says so and keeps its old lines', () => {
  commit({ 'src/a.ts': 'const a = 2\nrun(a)\n' })
  reviewed({ security: ['src/a.ts'] }, { report: '### src/a.ts\n- `security` · injection-sink · high · L1-L2 — p → f\n' })
  commit({ 'src/a.ts': 'const a = 2\nrun(bind(a))\n' })

  const [finding] = secondReview({ security: ['src/a.ts'] }).earlier.findings

  assert.deepEqual([finding.site, finding.lines], ['changed', [[1, 2]]])
})

test('a finding carried from an older review keeps its date', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed({ security: ['src/a.ts'] }, { report: '### src/a.ts\n- `comments` · R9 · REWRITE · L1 — p → f (from 2026-01-02)\n' })

  assert.equal(secondReview({ security: ['src/a.ts'] }).earlier.findings[0].from, '2026-01-02')
})

test('kept comments, boy-scout and cleared entries are not remembered as open findings', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  const report = [
    '### src/a.ts',
    '- `comments` · R2 · KEEP · L1 — carries a why',
    '',
    '**Not flagged:**',
    '- a look-alike',
    '',
    '**Boy-scout (untouched code, optional):**',
    '- `naming` · role-name · src/b.ts:L1 — p',
  ].join('\n')

  assert.deepEqual(reviewed({ security: ['src/a.ts'] }, { report }), { saved: true, findings: 0, unparsed: [] })
})

test('a bullet the parser cannot read is reported, never dropped in silence', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  const bullet = '- security: something is wrong at line 1'

  assert.deepEqual(reviewed({ security: ['src/a.ts'] }, { report: `### src/a.ts\n${bullet}\n` }).unparsed, [bullet])
})

test('the history keeps no text of a secret and only its owner can read it', () => {
  commit({ 'src/a.ts': 'const key = "hunter2"\n' })
  const report = '### src/a.ts\n- `security` · secret-in-source · high · L1 — "hunter2" is committed → rotate it\n'
  reviewed({ security: ['src/a.ts'] }, { report })

  const [file] = stateFiles()
  assert.ok(!readFileSync(file, 'utf8').includes('hunter2'))
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(statSync(join(file, '..')).mode & 0o777, 0o700)
})

test('worktrees share one history, and a pull request has its own', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed({ security: ['src/a.ts'] })
  const worktree = join(review.root, 'worktree')
  git('checkout', '-q', '--detach')
  git('worktree', 'add', '-q', worktree, 'feature')

  assert.equal(deltaOf({ security: ['src/a.ts'] }, { checkout: worktree }).history, 'earlier')
  assert.equal(deltaOf({ security: ['src/a.ts'] }).history, 'none')
  assert.equal(deltaOf({ security: ['src/a.ts'] }, {}, '--pr', '7').history, 'first')
})

test('a review of named paths keeps no history', () => {
  assert.equal(deltaOf({ security: ['src/a.ts'] }, { diff_args: null }).history, 'none')
  assert.equal(state('save').saved, false)
})

test('a damaged history counts as a first review', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed({ security: ['src/a.ts'] })
  writeFileSync(stateFiles()[0], '{"at":')

  assert.equal(deltaOf({ security: ['src/a.ts'] }).history, 'first')
})

test('saving drops the history of branches unused for sixty days', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed({ security: ['src/a.ts'] })
  const longAgo = new Date(Date.now() - 61 * 24 * 60 * 60 * 1000)
  utimesSync(stateFiles()[0], longAgo, longAgo)
  git('checkout', '-qb', 'other')

  reviewed({ security: ['src/a.ts'] })

  assert.deepEqual(stateFiles().map((file) => file.split('/').at(-1)), ['other.json'])
})

function reviewed(lenses, { unread = [], report = '', ...overrides } = {}) {
  deltaOf(lenses, overrides)
  review.run('change_parts.mjs')
  deliver(Object.keys(lenses).filter((lens) => !unread.includes(lens)), report)
  return state('save')
}

function secondReview(lenses) {
  const delta = deltaOf(lenses)
  const { narrowed } = state('narrow')
  return { delta, scope: contextJson('scope.json'), earlier: narrowed ? contextJson('earlier.json') : null }
}

function deltaOf(lenses, overrides = {}, ...args) {
  const paths = [...new Set(Object.values(lenses).flat())]
  const scope = {
    checkout,
    base: 'main',
    diff_args: ['main...HEAD'],
    files: paths.map((path) => ({ path, status: 'M', kind: 'source' })),
    skipped: [],
    spec: null,
    spec_focus: null,
    hookify: null,
    lenses: { active: Object.entries(lenses).map(([lens, files]) => ({ lens, files })), inactive: [] },
    ...overrides,
  }
  writeFileSync(join(context, 'scope.json'), JSON.stringify(scope))
  return state('delta', ...args)
}

function deliver(lenses, report) {
  const receipts = contextJson('parts.json').parts.map(({ receipt }) => receipt)
  for (const lens of lenses) {
    writeFileSync(join(context, `${lens}.md`), `Lens: ${lens} · files judged: 1 of 1\nReceipts: ${receipts.join(', ')}\n`)
  }
  writeFileSync(join(context, 'cr-report.md'), report)
}

function state(command, ...args) {
  return JSON.parse(review.run('review_state.mjs', command, ...args))
}

function contextJson(name) {
  return JSON.parse(readFileSync(join(context, name), 'utf8'))
}

function stateFiles() {
  const root = process.env.CODE_REVIEW_STATE_DIR
  return readdirSync(root).flatMap((repository) => readdirSync(join(root, repository)).map((name) => join(root, repository, name)))
}
