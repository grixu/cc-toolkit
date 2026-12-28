import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { createReview } from './review_fixture.mjs'

const DIR = '.ai/code-review/dismissed'
const LENSES = { correctness: ['src/total.ts'] }
const TOTAL = 'export function total(price) {\n  const rate = 0.1\n  return price * rate\n}\n'
const TWINS = TOTAL + TOTAL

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
    { id: 'total-magic-literal', family: 'readability', rule: 'magic-literal', path: 'src/total.ts', site: 'unchanged', lines: [[4, 4]], anchor: 'const rate = 0.1', reason: 'The rate is fixed by law.' },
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

for (const [family, rule] of [['regressions', 'caller-break'], ['coherence', 'doc-drift'], ['assumptions', 'version-skew']]) {
  test(`changed code brings a ${family} finding back too`, () => {
    dismissedOnBase({ family, rule })
    commit({ 'src/total.ts': TOTAL.replace('0.1', '0.2') })

    assert.deepEqual(matched().stopped.map(({ why }) => why), ['the code it was about changed'])
  })
}

test('a correctness finding returns when only one of its cited places changed', () => {
  dismissedOnBase({ family: 'correctness', rule: 'wrong-condition', lines: 'L2, L3' })
  commit({ 'src/total.ts': TOTAL.replace('price * rate', 'price + rate') })

  assert.deepEqual(matched().stopped.map(({ why }) => why), ['the code it was about changed'])
})

test('a dismissal stays with the copy it was about when equal lines move', () => {
  dismissedTwin('L7')
  commit({ 'src/total.ts': '// moved\n'.repeat(4) + TWINS })

  assert.deepEqual(matched().entries.map(({ lines }) => lines), [[[11, 11]]])
})

test('a dismissal does not pass to the other copy when its own is edited away', () => {
  dismissedTwin('L7')
  commit({ 'src/total.ts': TOTAL + TOTAL.replace('return price * rate', 'return price') })

  assert.deepEqual(matched().entries, [])
  assert.deepEqual(matched().stopped.map(({ why }) => why), ['the code it was about changed'])
})

test('an entry the reviewed branch adds, edits or breaks has no effect', () => {
  record([dismissal({}), dismissal({})])
  commit({})
  git('checkout', '-qb', 'feature')
  commit({ 'src/total.ts': TOTAL + '\n' })
  editEntry('total-magic-literal', (text) => text.replace('src/total.ts', 'src/other.ts'))
  editEntry('total-magic-literal-2', () => 'just a note')
  copyEntry('total-magic-literal', 'smuggled')
  commit({})

  assert.deepEqual(matched().entries.map(({ id, path }) => [id, path]).sort(), [
    ['total-magic-literal', 'src/total.ts'],
    ['total-magic-literal-2', 'src/total.ts'],
  ])
})

test('a review with no base takes the entries committed at HEAD', () => {
  dismissedOnBase({})
  review.writeScope(LENSES, { base: null })
  review.run('dismissals.mjs', 'match')

  assert.equal(readMatches().entries.length, 1)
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

  editEntry('total-wrong-condition', (text) => text.replaceAll('\n', '\r\n'))
  assert.equal(matched().entries.length, 1, 'rewritten line ends are no edit')

  editEntry('total-wrong-condition', (text) => text.replace('fixed by law', 'whatever'))
  assert.deepEqual(matched().entries, [])
})

test('an entry deleted in the checkout stops counting before the deletion is merged', () => {
  dismissedOnBase({ family: 'readability', rule: 'magic-literal' })

  run('delete', 'total-magic-literal')

  assert.deepEqual(matched(), { entries: [], stopped: [] })
})

test('an entry about security, the spec or a secret never counts, even when it sits on the base', () => {
  record([dismissal({}), dismissal({}), dismissal({})])
  editEntry('total-magic-literal', refile('security', 'injection-sink'))
  editEntry('total-magic-literal-2', refile('spec', 'missing-requirement'))
  editEntry('total-magic-literal-3', refile('hookify', 'block-api-keys'))
  commit({})
  git('checkout', '-qb', 'feature')
  commit({ 'src/total.ts': TOTAL + '\n' })

  const { entries, stopped } = matched()

  assert.deepEqual(entries, [])
  assert.deepEqual(stopped.map(({ why }) => why).sort(), [
    'a finding about a secret cannot be dismissed, since its entry would copy the line',
    'a security finding cannot be dismissed',
    'a spec finding cannot be dismissed',
  ])
})

test('recording takes comment verdicts and the rules a project owns', () => {
  const { recorded, refused } = record([
    dismissal({ family: 'comments', rule: 'R1' }),
    dismissal({ family: 'standards', rule: 'no-default-export' }),
    dismissal({ family: 'hookify', rule: 'warn-console-log' }),
  ])

  assert.deepEqual(refused, [])
  assert.equal(recorded.length, 3)
})

test('recording a rule about secrets writes no copy of the line', () => {
  const { recorded, refused } = record([dismissal({ family: 'hookify', rule: 'no-hardcoded-token' })])

  assert.deepEqual(recorded, [])
  assert.equal(refused.length, 1)
})

for (const [linked, target, link] of [['file', 'outside/a.ts', 'src/linked.ts'], ['directory', 'outside', 'src/linked']]) {
  test(`recording refuses code behind a linked ${linked}, which is no part of the change`, () => {
    mkdirSync(join(review.root, 'outside'))
    writeFileSync(join(review.root, 'outside/a.ts'), 'const elsewhere = 1\n')
    symlinkSync(join(review.root, target), join(checkout, link))

    const path = linked === 'file' ? link : `${link}/a.ts`
    const { refused } = record([dismissal({ path, lines: 'L1' })])

    assert.deepEqual(refused.map(({ why }) => why), ['its lines hold no code to recognise it by'])
  })
}

test('no command follows a dismissals directory that a branch linked out of the checkout', () => {
  const outside = join(review.root, 'outside')
  mkdirSync(outside)
  symlinkSync(outside, join(checkout, '.ai'))

  assert.throws(() => record([dismissal({})]), /leads out of the checkout/)
  assert.deepEqual(readdirSync(outside), [])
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

for (const [name, breakEntry] of [
  ['a date that is no date', (text) => text.replace(/review_after: .*/, 'review_after: never')],
  ['a day the calendar lacks', (text) => text.replace(/review_after: .*/, 'review_after: 2099-99-99')],
  ['no family', (text) => text.replace(/family: .*\n/, '')],
  ['a malformed code field', (text) => text.replace(/code: .*/, 'code: "L2"')],
]) {
  test(`an entry with ${name} is named as unreadable`, () => {
    dismissedOnBase({}, breakEntry)

    assert.deepEqual(matched().stopped.map(({ why }) => why), ['its file cannot be read as a dismissal'])
  })
}

test('an entry counts through its review date', () => {
  const today = new Date().toISOString().slice(0, 10)
  dismissedOnBase({}, (text) => text.replace(/review_after: .*/, `review_after: ${today}`))

  assert.equal(matched().entries.length, 1)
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

  writeFileSync(join(context, 'correctness.md'), 'Lens: correctness\n- see src/other.tsx:L1 and lib/src/other.ts:L1\n')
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

  const inHalfAYear = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  assert.deepEqual(renewed, [{ id: 'total-magic-literal', review_after: inHalfAYear }])
  assert.deepEqual(refused, [{ id: 'other-wrong-condition', why: 'the code it was about changed' }])
  assert.deepEqual(matched().entries.map(({ id }) => id), ['total-magic-literal'])
})

test('renewing in the worktree of a pull request counts in the next review of that pull request', () => {
  dismissedOnBase({}, expire)
  git('checkout', '-q', '--detach')
  saveReview('--pr', '7')

  const { remembered } = run('renew', 'total-magic-literal', '--pr', '7')

  assert.equal(remembered, true)
  review.run('review_state.mjs', 'delta', '--pr', '7')
  assert.equal(matched().entries.length, 1)
})

test('deleting takes an id named twice as one', () => {
  record([dismissal({})])

  assert.deepEqual(run('delete', 'total-magic-literal', 'total-magic-literal').deleted, ['total-magic-literal'])
})

test('a file whose name a shell would read as more than a name is no entry', () => {
  record([dismissal({})])
  copyEntry('total-magic-literal', 'x;id;')

  assert.deepEqual(run('list').entries.map(({ id }) => id), ['total-magic-literal'])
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

test('recording says whether git ignores the entry', () => {
  assert.equal(record([dismissal({})]).git_ignored, false)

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

function dismissedTwin(lines) {
  commit({ 'src/total.ts': TWINS })
  dismissedOnBase({ family: 'correctness', rule: 'wrong-condition', lines })
}

function matched(lenses = LENSES) {
  review.writeScope(lenses, { base: git('merge-base', 'main', 'HEAD').trim() })
  review.run('dismissals.mjs', 'match')
  return readMatches()
}

function readMatches() {
  return JSON.parse(readFileSync(join(context, 'dismissed.json'), 'utf8'))
}

function run(command, ...args) {
  return JSON.parse(review.run('dismissals.mjs', command, ...args, '--checkout', checkout))
}

function saveReview(...args) {
  review.writeScope(LENSES)
  review.run('review_state.mjs', 'delta', ...args)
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

function refile(family, rule) {
  return (text) => text.replace(/family: .*/, `family: ${family}`).replace(/rule: .*/, `rule: ${rule}`)
}

function expire(text) {
  return text.replace(/review_after: .*/, 'review_after: 2020-01-01')
}
