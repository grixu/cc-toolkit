import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { createReview } from './review_fixture.mjs'

const PATH = process.env.PATH
const LENSES = { correctness: ['a.ts', 'b.ts'] }
const DISMISSAL = `---
family: readability
rule: magic-literal
path: "a.ts"
code: "1:0a1b:1/1"
review_after: 2999-01-01
---
Fixed by law.
`

let review, git, commit

beforeEach(() => {
  review = createReview()
  ;({ git, commit } = review)
  process.env.CODE_REVIEW_STATE_DIR = join(review.root, 'state')
  answerGh({})
  commit({ 'base.ts': 'const base = 0\n' })
})

afterEach(() => {
  process.env.PATH = PATH
  review.remove()
})

test('a chain of pull requests names the layers around the branch and where it starts', () => {
  const { bottom, top } = threeLayers()
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'main'), pullRequest(12, 'middle', 'bottom'), pullRequest(13, 'top', 'middle')] })

  const stack = recorded()

  assert.equal(stack.source, 'pull-requests')
  assert.equal(stack.trunk, 'main')
  assert.deepEqual(stack.below.map(({ branch, pr }) => [branch, pr]), [['bottom', 11]])
  assert.deepEqual([stack.current.branch, stack.current.pr, stack.current.base], ['middle', 12, bottom])
  assert.deepEqual(stack.above.map(({ branch, head }) => [branch, head]), [['top', top]])
  assert.deepEqual(stack.notes, [])
})

test('a file that a layer above changes too is listed with the layer that changes it last', () => {
  const { top } = threeLayers()

  assert.deepEqual(recorded().later, [{ path: 'b.ts', branches: ['top'], head: top }])
})

test('a review of one layer names the branch below as its base, whatever commit it was given', () => {
  const { bottom } = threeLayers()

  recorded({ base: bottom, base_ref: bottom })
  assert.equal(scope().base_ref, 'bottom')

  recorded({ base: git('rev-parse', 'main').trim(), base_ref: 'main' })
  assert.equal(scope().base_ref, 'main')
})

test('`gh stack` answers first, and a merged layer is left out', () => {
  const { bottom, middle, top } = threeLayers()
  const layer = (name, head, base, rest) => ({ name, head, base, isCurrent: false, isMerged: false, isQueued: false, needsRebase: false, ...rest })
  answerGh({
    stack: {
      trunk: 'main',
      currentBranch: 'middle',
      branches: [
        layer('bottom', bottom, git('rev-parse', 'main').trim(), { isMerged: true }),
        layer('middle', middle, bottom, { isCurrent: true, pr: { number: 22, state: 'OPEN' } }),
        layer('top', top, middle),
      ],
    },
  })

  const stack = recorded()

  assert.equal(stack.source, 'gh-stack')
  assert.deepEqual(stack.below, [])
  assert.deepEqual([stack.current.pr, stack.current.base], [22, bottom])
  assert.deepEqual(stack.above.map(({ branch }) => branch), ['top'])
})

for (const [failure, answer] of [['is not in a stack', { stackExit: 2 }], ['is in several stacks', { stackExit: 6 }], ['prints no JSON', { stack: 'not json' }]]) {
  test(`local branches answer when the branch ${failure} and no pull request is open`, () => {
    threeLayers()
    answerGh(answer)

    const stack = recorded()

    assert.equal(stack.source, 'ancestry')
    assert.deepEqual([stack.below, stack.above].map((layers) => layers.map(({ branch }) => branch)), [['bottom'], ['top']])
    assert.match(stack.notes[0], /guessed from local branches/)
  })
}

test('a branch without a pull request still finds the ones it is built on', () => {
  threeLayers()
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'main')] })

  assert.deepEqual(recorded().below.map(({ branch, pr }) => [branch, pr]), [['bottom', 11]])
})

test('two pull requests on one parent are named and not read', () => {
  threeLayers()
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'main'), pullRequest(12, 'middle', 'bottom'), pullRequest(13, 'top', 'middle'), pullRequest(14, 'other', 'middle')] })

  const stack = recorded()

  assert.deepEqual(stack.above, [])
  assert.deepEqual(stack.notes, ['2 pull requests build on middle, so none of them was read'])
})

test('a fork whose branch has the same name is not part of the stack', () => {
  threeLayers()
  answerGh({ pullRequests: [pullRequest(12, 'middle', 'main'), { ...pullRequest(13, 'top', 'middle'), isCrossRepository: true }] })

  assert.equal(recorded(), null)
})

test('a layer above that cannot be fetched is named and does not stop the review', () => {
  threeLayers()
  const missing = { ...pullRequest(13, 'elsewhere', 'middle'), headRefOid: 'f'.repeat(40) }
  answerGh({ pullRequests: [pullRequest(12, 'middle', 'main'), missing] })

  const stack = recorded()

  assert.deepEqual(stack.later, [])
  assert.deepEqual(stack.notes, ['elsewhere is not in this clone and could not be fetched, so it was not read'])
})

test('a pull request reviewed on no branch is found by its number', () => {
  const { bottom } = threeLayers()
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'main'), pullRequest(12, 'middle', 'bottom')] })
  git('checkout', '-q', '--detach', 'middle')

  assert.equal(recorded({}, '--pr', '12').current.base, bottom)
})

test('a layer cut from an amended parent still starts at the old parent', () => {
  const { bottom } = threeLayers()
  amendBottom()
  answerGh({ pullRequests: chainOfTwo() })

  const { current, notes } = recorded()

  assert.deepEqual([current.base, current.behind_parent], [bottom, true])
  assert.deepEqual(notes, ['middle is behind bottom and needs a merge or a rebase'])
})

test('without a reflog the range of a layer below an amended parent is called uncertain', () => {
  threeLayers()
  amendBottom()
  git('reflog', 'expire', '--expire=now', '--all')
  answerGh({ pullRequests: chainOfTwo() })

  const { current, notes } = recorded()

  assert.equal(current.base, git('rev-parse', 'main').trim())
  assert.match(notes[0], /its old commits count as part of this layer/)
})

test('a branch straight on the trunk is no stack', () => {
  git('checkout', '-qb', 'alone')
  commit({ 'a.ts': 'const a = 1\n' })

  assert.equal(recorded(), null)
  assert.equal(scope().stack, undefined)
})

test('a review of named paths records no stack', () => {
  threeLayers()

  assert.equal(recorded({ diff_args: null, base: null }), null)
})

test('a dismissal somebody committed on a layer below does not silence this one', () => {
  git('checkout', '-qb', 'bottom')
  commit({ 'a.ts': 'const a = 1\n', '.ai/code-review/dismissed/a-magic-literal.md': DISMISSAL })
  const bottom = git('rev-parse', 'HEAD').trim()
  git('checkout', '-qb', 'middle')
  commit({ 'a.ts': 'const a = 1\nconst b = 2\n' })

  recorded({ base: bottom })
  review.run('dismissals.mjs', 'match')

  assert.deepEqual(readContext('dismissed.json').entries, [])
})

test('a dismissal this user recorded on a layer below counts here too', () => {
  git('checkout', '-qb', 'bottom')
  commit({ 'a.ts': 'const a = 1\n' })
  writeScope({ base: git('rev-parse', 'main').trim(), diff_args: ['main..HEAD'] })
  review.run('review_state.mjs', 'delta')
  writeFileSync(join(review.context, 'cr-report.md'), '**Tally:** 0 quality findings\n')
  review.run('review_state.mjs', 'save')
  const request = { path: 'a.ts', family: 'readability', rule: 'magic-literal', lines: 'L1', text: 'one', reason: 'Fixed by law.' }
  writeFileSync(join(review.context, 'dismiss.json'), JSON.stringify([request]))
  review.run('dismissals.mjs', 'record')
  commit({})
  const bottom = git('rev-parse', 'HEAD').trim()
  git('checkout', '-qb', 'middle')
  commit({ 'a.ts': 'const a = 1\nconst b = 2\n' })

  recorded({ base: bottom })
  review.run('dismissals.mjs', 'match')

  assert.deepEqual(readContext('dismissed.json').entries.map(({ id }) => id), ['a-magic-literal'])
})

function threeLayers() {
  git('checkout', '-qb', 'bottom')
  commit({ 'a.ts': 'const a = 1\n' })
  const bottom = git('rev-parse', 'HEAD').trim()
  git('checkout', '-qb', 'middle')
  commit({ 'b.ts': 'const b = 1\n' })
  const middle = git('rev-parse', 'HEAD').trim()
  git('checkout', '-qb', 'top')
  commit({ 'b.ts': 'const b = 2\n', 'c.ts': 'const c = 1\n' })
  const top = git('rev-parse', 'HEAD').trim()
  git('checkout', '-q', 'middle')
  return { bottom, middle, top }
}

function chainOfTwo() {
  return [pullRequest(11, 'bottom', 'main'), pullRequest(12, 'middle', 'bottom')]
}

function amendBottom() {
  git('checkout', '-q', 'bottom')
  review.write({ 'a.ts': 'const a = 3\n' })
  git('commit', '-qa', '--amend', '-m', 'amended')
  git('checkout', '-q', 'middle')
}

function pullRequest(number, branch, base) {
  const headRefOid = branch === 'other' ? null : tipOf(branch)
  return { number, headRefName: branch, baseRefName: base, headRefOid, isCrossRepository: false }
}

function tipOf(branch) {
  return git('for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`).trim() || null
}

function recorded(overrides = {}, ...args) {
  writeScope(overrides)
  return JSON.parse(review.run('stack_layers.mjs', 'record', ...args)).stack
}

function writeScope(overrides) {
  review.writeScope(LENSES, overrides)
}

function scope() {
  return readContext('scope.json')
}

function readContext(name) {
  return JSON.parse(readFileSync(join(review.context, name), 'utf8'))
}

// Stands in for the real `gh`, which would need a repository on GitHub.
function answerGh({ pullRequests = [], stack = null, stackExit = stack ? 0 : 9 }) {
  const bin = join(review.root, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'stack'), typeof stack === 'string' ? stack : JSON.stringify(stack))
  writeFileSync(join(bin, 'prs'), JSON.stringify(pullRequests))
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncase "$1" in\n  stack) command cat '${bin}/stack'; exit ${stackExit};;\n  pr) command cat '${bin}/prs';;\nesac\n`)
  chmodSync(join(bin, 'gh'), 0o755)
  process.env.PATH = bin + delimiter + PATH
}
