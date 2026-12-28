import assert from 'node:assert/strict'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { createReview } from './review_fixture.mjs'

const DIR = '.ai/code-review/dismissed'
const LENSES = { correctness: ['src/total.ts'] }
const TOTAL = 'export function total(price) {\n  const rate = 0.1\n  return price * rate\n}\n'

let review, checkout, context, git, commit, write

beforeEach(() => {
  review = createReview()
  ;({ checkout, context, git, commit, write } = review)
  process.env.CODE_REVIEW_STATE_DIR = join(review.root, 'state')
  git('config', 'user.name', 'Ada: "the" Reviewer')
  commit({ 'src/total.ts': TOTAL, 'src/other.ts': 'const other = 1\n' })
})

afterEach(() => review.remove())

test('a dismissal on the base silences its finding on a later branch, at the lines the code moved to', () => {
  dismissedOnBase({ family: 'readability', rule: 'magic-literal' })
  commit({ 'src/total.ts': '// moved\n\n' + TOTAL })

  assert.deepEqual(matched().entries, [
    { id: 'total-magic-literal', family: 'readability', rule: 'magic-literal', path: 'src/total.ts', site: 'unchanged', lines: [[4, 4]], reason: 'The rate is fixed by law.' },
  ])
})

test('changed code brings a correctness finding back and leaves a readability one to the merge', () => {
  record([dismissal({ family: 'correctness', rule: 'wrong-condition' }), dismissal({ family: 'readability', rule: 'magic-literal' })])
  commit({})
  git('checkout', '-qb', 'feature')
  commit({ 'src/total.ts': TOTAL.replace('0.1', '0.2') })

  const { entries, stopped } = matched()

  assert.deepEqual(entries.map(({ id, site }) => [id, site]), [['total-magic-literal', 'changed']])
  assert.deepEqual(stopped, [{ id: 'total-wrong-condition', path: 'src/total.ts', why: 'the code it was about changed' }])
})

test('an entry the reviewed branch adds or edits has no effect', () => {
  dismissedOnBase({ family: 'readability', rule: 'magic-literal' })
  editEntry('total-magic-literal', (text) => text.replace('src/total.ts', 'src/other.ts'))
  copyEntry('total-magic-literal', 'smuggled')
  commit({})

  assert.deepEqual(matched().entries.map(({ id, path }) => [id, path]), [['total-magic-literal', 'src/total.ts']])
})

test('an entry the user recorded works on that branch until somebody edits it', () => {
  git('checkout', '-qb', 'feature')
  commit({ 'src/total.ts': TOTAL + '\n' })
  saveReview()
  const { remembered } = record([dismissal({ family: 'correctness', rule: 'wrong-condition' })])
  commit({})

  assert.equal(remembered, true)
  assert.equal(matched().entries.length, 1)

  saveReview()
  assert.equal(matched().entries.length, 1, 'the next saved review keeps it')

  editEntry('total-wrong-condition', (text) => text.replace('fixed by law', 'whatever'))
  assert.deepEqual(matched().entries, [])
})

test('an entry deleted in the checkout stops counting before the deletion is merged', () => {
  dismissedOnBase({ family: 'readability', rule: 'magic-literal' })

  run('delete', 'total-magic-literal')

  assert.deepEqual(matched(), { entries: [], stopped: [] })
})

test('a security or spec entry never counts, even when it sits on the base', () => {
  dismissedOnBase({ family: 'readability', rule: 'magic-literal' }, (text) => text.replace('family: readability', 'family: security').replace('rule: magic-literal', 'rule: injection-sink'))

  const { entries, stopped } = matched()

  assert.deepEqual(entries, [])
  assert.equal(stopped[0].why, 'a security finding cannot be dismissed')
})

test('recording refuses a protected family, an unknown rule, a missing reason and lines without code', () => {
  const { recorded, refused } = record([
    dismissal({ family: 'security', rule: 'injection-sink' }),
    dismissal({ rule: 'no-such-rule' }),
    dismissal({ reason: '  ' }),
    dismissal({ lines: 'L40' }),
    dismissal({ lines: 'file-level' }),
  ])

  assert.deepEqual(recorded, [])
  assert.deepEqual(refused.map(({ why }) => why), [
    'a security finding cannot be dismissed',
    'no rule readability · no-such-rule exists',
    'no reason given',
    'its lines hold no code to recognise it by',
    'its lines hold no code to recognise it by',
  ])
})

test('an entry stops when its date passes, its file or rule is gone, or it cannot be read, and each is named', () => {
  record([1, 2, 3, 4].map(() => dismissal({})))
  record([dismissal({ path: 'src/other.ts', lines: 'L1' })])
  editEntry('total-magic-literal', expire)
  editEntry('total-magic-literal-2', (text) => text.replace('rule: magic-literal', 'rule: retired'))
  editEntry('total-magic-literal-3', () => 'just a note')
  commit({})
  git('checkout', '-qb', 'feature')
  rmSync(join(checkout, 'src/other.ts'))

  const { entries, stopped } = matched({ correctness: ['src/total.ts', 'src/other.ts'] })

  assert.deepEqual(entries.map(({ id }) => id), ['total-magic-literal-4'])
  assert.deepEqual(Object.fromEntries(stopped.map(({ id, why }) => [id, why])), {
    'other-magic-literal': 'its file is gone',
    'total-magic-literal': 'its review date 2020-01-01 has passed',
    'total-magic-literal-2': 'no rule readability · retired exists',
    'total-magic-literal-3': 'its file cannot be read as a dismissal',
  })
})

test('an entry about a file outside the change reaches the merge only when a lens cites that file', () => {
  dismissedOnBase({ path: 'src/other.ts', lines: 'L1' })

  assert.deepEqual(matched().entries, [])

  writeFileSync(join(context, 'correctness.md'), 'Lens: correctness\n- see src/other.ts:L1\n')
  assert.equal(matched().entries.length, 1)
})

test('renewing extends an expired entry at once and refuses one whose code changed', () => {
  record([dismissal({}), dismissal({ family: 'correctness', rule: 'wrong-condition', path: 'src/other.ts', lines: 'L1' })])
  editEntry('total-magic-literal', expire)
  commit({})
  git('checkout', '-qb', 'feature')
  commit({ 'src/other.ts': 'const other = 2\n' })
  saveReview()

  const { renewed, refused } = run('renew', 'total-magic-literal', 'other-wrong-condition')

  assert.deepEqual(renewed.map(({ id }) => id), ['total-magic-literal'])
  assert.deepEqual(refused, [{ id: 'other-wrong-condition', why: 'the code it was about changed' }])
  assert.deepEqual(matched().entries.map(({ id }) => id), ['total-magic-literal'])
})

test('the list shows who dismissed what, why, and whether it still counts', () => {
  record([dismissal({})])

  const { entries } = run('list')

  assert.equal(entries.length, 1)
  const { by, anchor, reason, status } = entries[0]
  assert.deepEqual({ by, anchor, reason, status }, {
    by: 'Ada: "the" Reviewer', anchor: 'const rate = 0.1', reason: 'The rate is fixed by law.', status: 'active',
  })
})

test('the directory option moves the entries, and a value outside the checkout falls back to the default', () => {
  const placed = (dir) => record([dismissal({})], '--dir', dir).recorded[0].file

  assert.equal(placed('docs/dismissed/'), 'docs/dismissed/total-magic-literal.md')
  assert.equal(placed('../elsewhere'), `${DIR}/total-magic-literal.md`)
  assert.equal(placed('/tmp/elsewhere'), `${DIR}/total-magic-literal-2.md`)
  assert.equal(placed('${user_config.dismissals_dir}'), `${DIR}/total-magic-literal-3.md`)
})

test('recording says when git ignores the entry', () => {
  write({ '.gitignore': '.ai/\n' })

  assert.equal(record([dismissal({})]).git_ignored, true)
})

function dismissal(overrides) {
  return { family: 'readability', rule: 'magic-literal', path: 'src/total.ts', lines: 'L2', reason: 'The rate is fixed by law.', ...overrides }
}

function record(requests, ...args) {
  review.writeScope(LENSES)
  writeFileSync(join(context, 'dismiss.json'), JSON.stringify(requests))
  return JSON.parse(review.run('dismissals.mjs', 'record', ...args))
}

function dismissedOnBase(overrides, change = (text) => text) {
  const [{ id }] = record([dismissal(overrides)]).recorded
  editEntry(id, change)
  commit({})
  git('checkout', '-qb', 'feature')
  commit({ 'src/total.ts': TOTAL + '\n' })
}

function matched(lenses = LENSES) {
  review.writeScope(lenses, { base: git('merge-base', 'main', 'HEAD').trim() })
  review.run('dismissals.mjs', 'match')
  return JSON.parse(readFileSync(join(context, 'dismissed.json'), 'utf8'))
}

function run(command, ...ids) {
  return JSON.parse(review.run('dismissals.mjs', command, ...ids, '--checkout', checkout))
}

function saveReview() {
  review.writeScope(LENSES)
  review.run('review_state.mjs', 'delta')
  writeFileSync(join(context, 'cr-report.md'), '## Code review\n')
  review.run('review_state.mjs', 'save')
}

function editEntry(id, change) {
  const path = join(checkout, DIR, `${id}.md`)
  writeFileSync(path, change(readFileSync(path, 'utf8')))
}

function copyEntry(id, copy) {
  writeFileSync(join(checkout, DIR, `${copy}.md`), readFileSync(join(checkout, DIR, `${id}.md`)))
}

function expire(text) {
  return text.replace(/review_after: .*/, 'review_after: 2020-01-01')
}
