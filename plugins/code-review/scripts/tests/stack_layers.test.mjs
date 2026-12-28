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

test('a pull request sees every layer below and above it, bottom to top', () => {
  threeLayers()
  answerGh({ pullRequests: chainOfThree() })

  git('checkout', '-q', 'top')
  const fromTop = recorded()
  git('checkout', '-q', 'bottom')
  const fromBottom = recorded()

  assert.deepEqual([fromTop.trunk, branchesOf(fromTop.below)], ['main', ['bottom', 'middle']])
  assert.deepEqual([fromBottom.trunk, branchesOf(fromBottom.above)], ['main', ['middle', 'top']])
})

test('a file that layers above change too lists them all, with the head of the last', () => {
  threeLayers()
  git('checkout', '-q', 'top')
  git('checkout', '-qb', 'summit')
  commit({ 'b.ts': 'const b = 3\n' })
  answerGh({ pullRequests: [...chainOfThree(), pullRequest(14, 'summit', 'top')] })
  git('checkout', '-q', 'middle')

  assert.deepEqual(recorded().later, [{ path: 'b.ts', branches: ['top', 'summit'], head: tipOf('summit') }])
})

test('a layer above that never saw the latest version of a file says nothing about it', () => {
  threeLayers()
  commit({ 'b.ts': 'const b = 1 / 0\n' })
  answerGh({ pullRequests: chainOfThree() })

  const stack = recorded()

  assert.deepEqual(stack.later, [])
  assert.deepEqual(stack.notes, ['top is behind middle and needs a merge or a rebase'])
})

test('a review of one layer names the branch below as its base', () => {
  const { bottom } = threeLayers()

  recorded({ base: bottom, base_ref: bottom })

  assert.equal(scope().base_ref, 'bottom')
})

test('a review from the trunk, or of the bottom layer, names the trunk as its base', () => {
  threeLayers()
  const base = tipOf('main')

  recorded({ base, base_ref: base })
  assert.equal(scope().base_ref, 'main')

  git('checkout', '-q', 'bottom')
  recorded({ base, base_ref: base })
  assert.equal(scope().base_ref, 'main')
})

test('`gh stack` answers first, and a merged layer is left out', () => {
  const { bottom, middle } = threeLayers()
  const layer = (name, head, base, rest) => ({ name, head, base, isCurrent: false, isMerged: false, isQueued: false, needsRebase: false, ...rest })
  answerGh({
    pullRequests: chainOfThree(),
    stack: {
      trunk: 'main',
      currentBranch: 'middle',
      branches: [
        layer('bottom', bottom, tipOf('main'), { isMerged: true }),
        layer('middle', middle, bottom, { isCurrent: true, pr: { number: 22, state: 'OPEN' } }),
        layer('top', bottom, middle),
      ],
    },
  })

  const stack = recorded()

  assert.equal(stack.source, 'gh-stack')
  assert.deepEqual(stack.below, [])
  assert.deepEqual([stack.current.pr, stack.current.base], [22, bottom])
  assert.deepEqual(stack.above.map(({ branch, head }) => [branch, head]), [['top', tipOf('top')]])
})

test('commits a layer took in from the one below are not its own, whatever base `gh stack` recorded', () => {
  const { bottom, middle } = threeLayers()
  git('checkout', '-q', 'bottom')
  commit({ 'a.ts': 'const a = 2\n' })
  git('checkout', '-q', 'middle')
  git('merge', '-q', '--no-edit', 'bottom')
  const layer = (name, head, base) => ({ name, head, base, isMerged: false })
  answerGh({ stack: { trunk: 'main', currentBranch: 'middle', branches: [layer('bottom', bottom, tipOf('main')), layer('middle', middle, bottom)] } })

  assert.equal(recorded().current.base, tipOf('bottom'))
})

for (const [failure, answer] of [['is not in a stack', { stackExit: 2 }], ['is in several stacks', { stackExit: 6 }], ['prints no JSON', { stack: 'not json' }]]) {
  test(`local branches answer when the branch ${failure} and no pull request is open`, () => {
    threeLayers()
    answerGh(answer)

    const stack = recorded()

    assert.equal(stack.source, 'ancestry')
    assert.deepEqual([stack.below, stack.above].map(branchesOf), [['bottom'], ['top']])
    assert.match(stack.notes[0], /guessed from local branches/)
  })
}

test('local branches answer when `gh` cannot list pull requests', () => {
  threeLayers()
  answerGh({ pullRequests: null })

  assert.equal(recorded().source, 'ancestry')
})

test('local branches name one line of layers, without a merged side branch or a second name for a layer', () => {
  threeLayers()
  git('branch', 'bottom-copy', 'bottom')
  git('checkout', '-qb', 'side', 'main')
  commit({ 'side.ts': 'const side = 1\n' })
  git('checkout', '-q', 'top')
  git('merge', '-q', '--no-edit', 'side')

  const { below } = recorded()

  assert.equal(below.length, 2)
  assert.match(below[0].branch, /^bottom/)
  assert.equal(below[1].branch, 'middle')
})

test('a branch that shares its name with a tag keeps its name', () => {
  threeLayers()
  git('tag', 'bottom', 'main')

  assert.deepEqual(branchesOf(recorded().below), ['bottom'])
})

for (const [where, branch] of [['on the trunk', 'main'], ['on a branch without commits', 'fresh']]) {
  test(`branches cut from the trunk are no layers above a review ${where}`, () => {
    threeLayers()
    git('checkout', '-q', '-B', branch, 'main')

    assert.equal(recorded(), null)
  })
}

test('a branch without a pull request still finds the ones it is built on', () => {
  threeLayers()
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'main')] })

  assert.deepEqual(recorded().below.map(({ branch, pr }) => [branch, pr]), [['bottom', 11]])
})

test('a release pull request from the trunk does not make every branch a layer', () => {
  threeLayers()
  git('branch', 'release', 'main')
  answerGh({ pullRequests: [pullRequest(10, 'main', 'release'), pullRequest(12, 'middle', 'main')] })

  assert.equal(recorded(), null)
})

test('a stack whose trunk is not in this clone is not recorded', () => {
  threeLayers()
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'elsewhere'), pullRequest(12, 'middle', 'bottom')] })

  assert.equal(recorded(), null)
})

test('two pull requests on one parent are named and not read', () => {
  threeLayers()
  answerGh({ pullRequests: [pullRequest(12, 'middle', 'main'), pullRequest(13, 'top', 'middle'), pullRequest(14, 'other', 'middle')] })

  const stack = recorded()

  assert.deepEqual(stack.above, [])
  assert.deepEqual(stack.notes, ['2 pull requests build on middle, so none of them was read'])
})

test('a pull request from a fork is a layer when it is reviewed by its number', () => {
  const { bottom } = threeLayers()
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'main'), { ...pullRequest(12, 'middle', 'bottom'), isCrossRepository: true }, pullRequest(13, 'top', 'middle')] })
  git('checkout', '-q', '--detach', 'middle')

  const stack = recorded({}, '--pr', '12')

  assert.deepEqual([stack.current.base, stack.above], [bottom, []])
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
  assert.deepEqual(stack.notes, ['the pushed head of elsewhere could not be fetched, so the layer was not read'])
})

test('a layer above is read as pushed, even when the local branch says otherwise', () => {
  const { middle } = threeLayers()
  git('checkout', '-q', '--detach', 'middle')
  commit({ 'b.ts': 'const pushed = 1\n' })
  const pushed = git('rev-parse', 'HEAD').trim()
  git('checkout', '-q', 'middle')
  answerGh({ pullRequests: [pullRequest(12, 'middle', 'main'), { ...pullRequest(13, 'top', 'middle'), headRefOid: pushed }] })

  const { above, notes } = recorded()

  assert.deepEqual([above[0].head, above[0].base], [pushed, middle])
  assert.deepEqual(notes, ['top was read as pushed, and the local branch differs'])
})

test('a stack behind its trunk is not a warning', () => {
  threeLayers()
  git('checkout', '-q', 'main')
  commit({ 'base.ts': 'const base = 1\n' })
  git('checkout', '-q', 'middle')
  answerGh({ pullRequests: chainOfThree() })

  assert.deepEqual(recorded().notes, [])
})

test('a pull request reviewed on no branch is found by its number', () => {
  const { bottom } = threeLayers()
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'main'), pullRequest(12, 'middle', 'bottom')] })
  git('checkout', '-q', '--detach', 'middle')
  commit({ 'b.ts': 'const unpushed = 1\n' })

  assert.equal(recorded({}, '--pr', '12').current.base, bottom)
})

for (const [change, rework] of [['added to', reworkBottom], ['amended on', amendBottom]]) {
  test(`a commit ${change} the layer below and not pushed yet is not part of this layer`, () => {
    threeLayers()
    const pullRequests = chainOfTwo()
    const pushed = tipOf('bottom')
    rework()
    git('rebase', '-q', '--onto', 'bottom', pushed, 'middle')
    answerGh({ pullRequests })

    const { current, notes } = recorded()

    assert.equal(current.base, tipOf('bottom'))
    assert.deepEqual(notes, ['bottom was read as pushed, and the local branch differs'])
  })
}

test('a layer cut from an amended parent still starts at the old parent', () => {
  const { bottom } = threeLayers()
  amendBottom()
  answerGh({ pullRequests: chainOfTwo() })

  const { current, notes } = recorded()

  assert.equal(current.base, bottom)
  assert.deepEqual(notes, ['middle is behind bottom and needs a merge or a rebase'])
})

for (const [forgotten, command] of [['everything', ['expire', '--expire=now', '--all']], ['the commit before the amend', ['delete', 'bottom@{1}']]]) {
  test(`the range of a layer below an amended parent is called uncertain once the reflog forgot ${forgotten}`, () => {
    threeLayers()
    amendBottom()
    git('reflog', ...command)
    answerGh({ pullRequests: chainOfTwo() })

    const { current, notes } = recorded()

    assert.equal(current.base, tipOf('main'))
    assert.match(notes[0], /its old commits count as part of this layer/)
  })
}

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
  git('checkout', '-qb', 'middle')
  commit({ 'a.ts': 'const a = 1\nconst b = 2\n' })
  answerGh({ pullRequests: chainOfTwo() })

  for (const base of [tipOf('bottom'), null]) {
    recorded({ base })
    review.run('dismissals.mjs', 'match')

    assert.deepEqual(readContext('dismissed.json').entries, [])
  }
})

test('a dismissal merged into a shared branch counts when only local branches name it a layer', () => {
  git('checkout', '-qb', 'develop')
  commit({ 'a.ts': 'const a = 1\n', '.ai/code-review/dismissed/a-magic-literal.md': DISMISSAL })
  git('checkout', '-qb', 'feature')
  commit({ 'a.ts': 'const a = 1\nconst b = 2\n' })

  recorded({ base: tipOf('develop') })
  review.run('dismissals.mjs', 'match')

  assert.equal([...readContext('dismissed.json').entries, ...readContext('dismissed.json').stopped].length, 1)
})

test('a dismissal below the lowest pull request does not silence a review that covers it', () => {
  git('checkout', '-qb', 'unopened')
  commit({ 'a.ts': 'const a = 1\n', '.ai/code-review/dismissed/a-magic-literal.md': DISMISSAL })
  git('checkout', '-qb', 'bottom')
  commit({ 'a.ts': 'const a = 1\nconst b = 2\n' })
  git('checkout', '-qb', 'middle')
  commit({ 'a.ts': 'const a = 1\nconst b = 3\n' })
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'unopened'), pullRequest(12, 'middle', 'bottom')] })

  recorded({ base: tipOf('main') })
  review.run('dismissals.mjs', 'match')

  assert.deepEqual([...readContext('dismissed.json').entries, ...readContext('dismissed.json').stopped], [])
})

for (const [where, args] of [['', []], [' by its pull request number', ['--pr', '11']]]) {
  test(`a dismissal this user recorded on a layer below${where} counts here too`, () => {
    git('checkout', '-qb', 'bottom')
    commit({ 'a.ts': 'const a = 1\n' })

    writeScope({ base: tipOf('main'), diff_args: ['main..HEAD'] })
    review.run('review_state.mjs', 'delta', ...args)
    writeFileSync(join(review.context, 'cr-report.md'), '**Tally:** 0 quality findings\n')
    review.run('review_state.mjs', 'save')

    const request = { path: 'a.ts', family: 'readability', rule: 'magic-literal', lines: 'L1', text: 'one', reason: 'Fixed by law.' }
    writeFileSync(join(review.context, 'dismiss.json'), JSON.stringify([request]))
    review.run('dismissals.mjs', 'record')
    commit({})

    git('checkout', '-qb', 'middle')
    commit({ 'a.ts': 'const a = 1\nconst b = 2\n' })
    answerGh({ pullRequests: chainOfTwo() })

    recorded({ base: tipOf('bottom') })
    review.run('review_state.mjs', 'delta')
    review.run('dismissals.mjs', 'match')

    assert.deepEqual(readContext('dismissed.json').entries.map(({ id }) => id), ['a-magic-literal'])
  })
}

function threeLayers() {
  git('checkout', '-qb', 'bottom')
  commit({ 'a.ts': 'const a = 1\n' })

  git('checkout', '-qb', 'middle')
  commit({ 'b.ts': 'const b = 1\n' })

  git('checkout', '-qb', 'top')
  commit({ 'b.ts': 'const b = 2\n', 'c.ts': 'const c = 1\n' })

  git('checkout', '-q', 'middle')
  return { bottom: tipOf('bottom'), middle: tipOf('middle'), top: tipOf('top') }
}

function chainOfThree() {
  return [...chainOfTwo(), pullRequest(13, 'top', 'middle')]
}

function chainOfTwo() {
  return [pullRequest(11, 'bottom', 'main'), pullRequest(12, 'middle', 'bottom')]
}

function reworkBottom() {
  git('checkout', '-q', 'bottom')
  commit({ 'a.ts': 'const a = 2\n' })
}

function amendBottom() {
  git('checkout', '-q', 'bottom')
  review.write({ 'a.ts': 'const a = 3\n' })
  git('commit', '-qa', '--amend', '-m', 'amended')
  git('checkout', '-q', 'middle')
}

function pullRequest(number, branch, base) {
  return { number, headRefName: branch, baseRefName: base, headRefOid: tipOf(branch), isCrossRepository: false }
}

function branchesOf(layers) {
  return layers.map(({ branch }) => branch)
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

function answerGh({ pullRequests = [], stack = null, stackExit = stack ? 0 : 9 }) {
  const bin = join(review.root, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'stack'), typeof stack === 'string' ? stack : JSON.stringify(stack))
  writeFileSync(join(bin, 'prs'), JSON.stringify(pullRequests))
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncase "$1" in\n  stack) command cat '${bin}/stack'; exit ${stackExit};;\n  pr) command cat '${bin}/prs';;\nesac\n`)
  chmodSync(join(bin, 'gh'), 0o755)
  process.env.PATH = bin + delimiter + PATH
}
