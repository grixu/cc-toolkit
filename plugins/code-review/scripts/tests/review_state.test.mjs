import assert from 'node:assert/strict'
import { chmodSync, readFileSync, readdirSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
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
  write({ 'src/new.ts': 'const added = 1\n', 'src/a.ts': 'const a = 2\n', 'docs/My page.md': 'new\n', 'logo.png': 'a\0b' })
  symlinkSync('a.ts', join(checkout, 'src/link.ts'))
  const lenses = { security: ['src/new.ts', 'src/a.ts', 'docs/My page.md', 'logo.png', 'src/link.ts'] }
  reviewed(lenses, { diff_args: ['main'] })
  commit({})

  assert.equal(deltaOf(lenses).new_files, 0)
})

test('a change git shows without content lines still makes the file new', () => {
  const lenses = { security: ['logo.png', 'latin.txt', 'run.sh'] }
  const latin = (byte) => Buffer.from([0x63, byte, 0x0a])
  commit({ 'logo.png': 'a\0b', 'latin.txt': latin(0xe9), 'run.sh': 'echo\n' })
  const newAfter = (change) => {
    reviewed(lenses)
    change()
    return deltaOf(lenses).new_files
  }

  assert.equal(newAfter(() => commit({ 'logo.png': 'a\0c' })), 1)
  assert.equal(newAfter(() => commit({ 'latin.txt': latin(0xe8) })), 1)
  assert.equal(newAfter(() => {
    chmodSync(join(checkout, 'run.sh'), 0o755)
    commit({})
  }), 1)
})

test('the same edit moved to another function makes the file new', () => {
  const lenses = { security: ['src/c.ts'] }
  const block = (name, value) => `function ${name}() {\n  one()\n  two()\n  three()\n  return ${value}\n  four()\n  five()\n  six()\n}\n`
  git('checkout', '-q', 'main')
  commit({ 'src/c.ts': block('first', 1) + block('second', 1) })
  git('checkout', '-qB', 'feature')
  commit({ 'src/c.ts': block('first', 2) + block('second', 1) })
  reviewed(lenses)
  commit({ 'src/c.ts': block('first', 1) + block('second', 2) })

  assert.equal(deltaOf(lenses).new_files, 1)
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
  finishReview(['security'])

  assert.equal(deltaOf({ security: ['src/a.ts', 'src/b.ts'] }).new_files, 0)
})

test('a file whose change was not read whole after an edit is new again for that lens', () => {
  const lenses = { security: ['src/a.ts'], coherence: ['src/a.ts'] }
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed(lenses)
  commit({ 'src/a.ts': 'const a = 3\n' })
  reviewed(lenses, { unread: ['coherence'] })

  assert.deepEqual(secondReview(lenses).scope.lenses.active.map(({ lens }) => lens), ['coherence'])
})

test('a lens that skipped a part has not read the files in it', () => {
  const lenses = { security: ['src/a.ts', 'src/big.ts'] }
  commit({ 'src/a.ts': 'const a = 2\n', 'src/big.ts': 'const row = "some text to fill the part"\n'.repeat(900) })
  deltaOf(lenses)
  review.run('change_parts.mjs')
  const { parts } = contextJson('parts.json')
  const partOfSmallFile = parts.find(({ files }) => files.some(({ path }) => path === 'src/a.ts'))
  review.writeLensOutput('security', [partOfSmallFile.receipt])
  writeFileSync(join(context, 'cr-report.md'), '')
  state('save')

  assert.deepEqual(secondReview(lenses).scope.lenses.active[0].files, ['src/big.ts'])
})

test('a file outside the parts counts as read only when the lens judged every file', () => {
  const lenses = { security: ['src/a.ts', 'logo.png'] }
  commit({ 'src/a.ts': 'const a = 2\n', 'logo.png': 'a\0b' })
  const newAfter = (judged) => {
    deltaOf(lenses)
    review.run('change_parts.mjs')
    review.writeLensOutput('security', contextJson('parts.json').parts.map(({ receipt }) => receipt), judged)
    writeFileSync(join(context, 'cr-report.md'), '')
    state('save')
    return deltaOf(lenses).new_files
  }

  assert.equal(newAfter('1 of 2'), 1)
  assert.equal(newAfter('2 of 2'), 0)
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

test('a changed spec, spec focus, hookify rule or standards file asks for a full review', () => {
  const lenses = { security: ['src/a.ts'] }
  const inputs = { spec: join(checkout, 'SPEC.md'), hookify: [join(checkout, '.claude/hookify.rule.md')] }
  write({ 'SPEC.md': 'one\n', '.claude/hookify.rule.md': 'one\n', 'CODING_STANDARDS.md': 'one\n' })
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed(lenses, inputs)
  const rulesChanged = (overrides = {}) => deltaOf(lenses, { ...inputs, ...overrides }).rules_changed

  assert.equal(rulesChanged(), false)
  assert.equal(rulesChanged({ spec_focus: 'S1' }), true)
  for (const path of ['SPEC.md', '.claude/hookify.rule.md', 'CODING_STANDARDS.md']) {
    write({ [path]: 'two\n' })
    assert.equal(rulesChanged(), true, path)
    write({ [path]: 'one\n' })
  }
})

test('what a lens read under the old rules does not count under the new ones', () => {
  const lenses = { security: ['src/a.ts'], coherence: ['src/a.ts'] }
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed(lenses)
  write({ 'CLAUDE.md': 'never use any\n' })
  reviewed(lenses, { unread: ['coherence'] })

  assert.deepEqual(secondReview(lenses).scope.lenses.active.map(({ lens }) => lens), ['coherence'])
})

test('a base with another name is reported and starts nothing over', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed({ security: ['src/a.ts'] })

  assert.equal(deltaOf({ security: ['src/a.ts'] }, { base: 'dd04c2e' }).base_changed, null)
  const delta = deltaOf({ security: ['src/a.ts'] }, { base_ref: 'develop' })
  assert.deepEqual([delta.base_changed, delta.new_files], [{ from: 'main', to: 'develop' }, 0])
})

test('rule directories linked into a loop or out of the checkout do not stop the review', () => {
  const rules = join(checkout, '.claude/rules')
  commit({ 'src/a.ts': 'const a = 2\n', '.claude/rules/style.md': 'no any\n' })
  for (const [name, target] of [['one', '.'], ['two', '.'], ['disk', '/']]) symlinkSync(target, join(rules, name))
  reviewed({ security: ['src/a.ts'] })
  write({ '.claude/rules/style.md': 'any is fine\n' })

  assert.equal(deltaOf({ security: ['src/a.ts'] }).rules_changed, true)
})

test('an edit made while the user decides what to cover is new', () => {
  const lenses = { security: ['src/a.ts'] }
  commit({ 'src/a.ts': 'const a = 2\n' })
  reviewed(lenses)
  deltaOf(lenses)
  commit({ 'src/a.ts': 'const a = 3\n' })

  assert.equal(state('narrow').new, 1)
})

test('an open finding stays until a report leaves it out, wherever its file went', () => {
  const lenses = { security: ['src/a.ts'] }
  commit({ 'src/a.ts': 'const a = 2\n', 'src/b.ts': 'const b = 2\n' })
  reviewed({ security: ['src/a.ts', 'src/b.ts'] }, { report: '### src/b.ts\n- `security` · injection-sink · high · L1 — p → f\n' })
  commit({ 'src/b.ts': 'const b = 1\n', 'src/a.ts': 'const a = 3\n' })

  const { delta, earlier } = secondReview(lenses)
  finishReview(['security'])

  assert.equal(delta.open_findings, 1)
  assert.equal(earlier.findings[0].path, 'src/b.ts')
  assert.equal(deltaOf(lenses).open_findings, 0)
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

test('a finding on repeated code points at the copy nearest to where it was', () => {
  commit({ 'src/a.ts': 'run(a)\nconst a = 2\nrun(a)\n' })
  reviewed({ security: ['src/a.ts'] }, { report: '### src/a.ts\n- `security` · injection-sink · high · L3 — p → f\n' })
  commit({ 'src/a.ts': 'run(a)\n// one\nconst a = 2\nrun(a)\n' })

  assert.deepEqual(secondReview({ security: ['src/a.ts'] }).earlier.findings[0].lines, [[4, 4]])
})

test('a finding that also cites a blank line is still found by its code', () => {
  commit({ 'src/a.ts': 'const a = 2\n\nrun(a)\n' })
  reviewed({ security: ['src/a.ts'] }, { report: '### src/a.ts\n- `security` · injection-sink · high · L2, L3 — p → f\n' })

  const [finding] = secondReview({ security: ['src/a.ts'] }).earlier.findings

  assert.deepEqual([finding.site, finding.lines], ['unchanged', [[3, 3]]])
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

for (const mark of ['(fixed in top) (from 2026-01-02)', '(rewritten in feat/top) (from 2026-01-02)']) {
  test(`a finding marked ${mark} comes back without what a layer above did to it`, () => {
    commit({ 'src/a.ts': 'const a = 2\n' })
    reviewed({ security: ['src/a.ts'] }, { report: `### src/a.ts\n- \`security\` · injection-sink · high · L1 — p → f ${mark}\n` })

    const [finding] = secondReview({ security: ['src/a.ts'] }).earlier.findings

    assert.deepEqual([finding.text, finding.from], ['p → f', '2026-01-02'])
  })
}

test('a bullet wrapped over several lines keeps its text and its date', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  const report = '### src/a.ts\n- `comments` · R9 · REWRITE · L1 — stale →\n  "// one\n  // two" (from 2026-01-02)\n'
  reviewed({ security: ['src/a.ts'] }, { report })

  const [finding] = secondReview({ security: ['src/a.ts'] }).earlier.findings

  assert.deepEqual([finding.text, finding.from], ['stale → "// one // two"', '2026-01-02'])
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

test('a hit of a CI scanner is no open finding', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  const report = '### src/a.ts\n\n**Static scanners:**\n- Gitleaks (artifact, 1a2b3c4d): `generic-api-key` · high · src/a.ts:L1\n'

  assert.deepEqual(reviewed({ security: ['src/a.ts'] }, { report }), { saved: true, findings: 0, unparsed: [] })
})

test('a bullet the parser cannot read is reported, never dropped in silence', () => {
  commit({ 'src/a.ts': 'const a = 2\n' })
  const bullet = '- security: something is wrong at line 1'

  assert.deepEqual(reviewed({ security: ['src/a.ts'] }, { report: `### src/a.ts\n${bullet}\n` }).unparsed, [bullet])
})

test('the history keeps no text of a secret and only its owner can read it', () => {
  commit({ 'src/a.ts': 'const key = "hunter2"\n' })
  const bullets = ['`security` · secret-in-source', '`security` · `secret-in-source`', '`hookify` · no-hardcoded-api-keys']
  const report = `### src/a.ts\n${bullets.map((rule) => `- ${rule} · high · L1 — "hunter2" is committed → rotate it\n`).join('')}`
  reviewed({ security: ['src/a.ts'] }, { report })

  const [file] = stateFiles()
  assert.ok(!readFileSync(file, 'utf8').includes('hunter2'))
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).findings.map(({ sites }) => sites), [[], [], []])
  assert.equal(secondReview({ security: ['src/a.ts'] }).earlier.findings[0].site, 'unknown')
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(statSync(join(file, '..')).mode & 0o777, 0o700)
})

test('worktrees share one history, and a pull request has its own', () => {
  commit({ 'src/a.ts': 'const a = 2\n', 'SPEC.md': 'spec\n' })
  reviewed({ security: ['src/a.ts'] }, { spec: join(checkout, 'SPEC.md') })
  const worktree = join(review.root, 'worktree')
  git('checkout', '-q', '--detach')
  git('worktree', 'add', '-q', worktree, 'feature')

  const fromWorktree = deltaOf({ security: ['src/a.ts'] }, { checkout: worktree, spec: join(worktree, 'SPEC.md') })
  assert.deepEqual([fromWorktree.history, fromWorktree.rules_changed], ['earlier', false])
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
  git('checkout', '-qb', 'recent')
  reviewed({ security: ['src/a.ts'] })
  setAge('feature.json', 61)
  setAge('recent.json', 59)
  git('checkout', '-qb', 'other')

  reviewed({ security: ['src/a.ts'] })

  assert.deepEqual(stateFiles().map((file) => basename(file)).sort(), ['other.json', 'recent.json'])
})

function reviewed(lenses, { unread = [], report = '', ...overrides } = {}) {
  deltaOf(lenses, overrides)
  return finishReview(Object.keys(lenses).filter((lens) => !unread.includes(lens)), report)
}

function finishReview(lenses, report = '') {
  review.run('change_parts.mjs')
  deliver(lenses, report)
  return state('save')
}

function secondReview(lenses, overrides) {
  const delta = deltaOf(lenses, overrides)
  state('narrow')
  return { delta, scope: contextJson('scope.json'), earlier: contextJson('earlier.json') }
}

function deltaOf(lenses, overrides = {}, ...args) {
  review.writeScope(lenses, overrides)
  return state('delta', ...args)
}

function deliver(lenses, report) {
  const receipts = contextJson('parts.json').parts.map(({ receipt }) => receipt)
  for (const lens of lenses) review.writeLensOutput(lens, receipts)
  writeFileSync(join(context, 'cr-report.md'), report)
}

function setAge(name, days) {
  const date = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  utimesSync(stateFiles().find((file) => basename(file) === name), date, date)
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
