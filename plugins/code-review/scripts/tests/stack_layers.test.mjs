import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

    dismissedHere(tipOf('main'), ...args)

    git('checkout', '-qb', 'middle')
    commit({ 'a.ts': 'const a = 1\nconst b = 2\n' })
    answerGh({ pullRequests: chainOfTwo() })

    recorded({ base: tipOf('bottom') })
    review.run('review_state.mjs', 'delta')
    review.run('dismissals.mjs', 'match')

    assert.deepEqual(readContext('dismissed.json').entries.map(({ id }) => id), ['a-magic-literal'])
  })
}

test('the whole stack is read from its top, wherever in it the user stands', () => {
  const { bottom, middle, top } = threeLayers()
  answerGh({ pullRequests: chainOfThree() })

  for (const branch of ['bottom', 'middle', 'top']) {
    git('checkout', '-q', branch)
    const whole = shownWhole()

    assert.deepEqual([whole.checked_out, whole.trunk_base, whole.files], [branch, tipOf('main'), 3])
    assert.deepEqual([...whole.below, whole.current].map(({ head }) => head), [bottom, middle, top])
    assert.deepEqual([whole.above, whole.notes], [[], ['a defect that one layer adds and a later one fixes does not show here']])
  }
})

test('the whole stack of a pull request is read from any checkout', () => {
  const { bottom, top } = threeLayers()
  answerGh({ pullRequests: chainOfThree() })
  git('checkout', '-q', 'main')
  commit({ 'base.ts': 'const base = 1\n' })

  const whole = shownWhole('--pr', '11')

  assert.deepEqual([whole.below[0].head, whole.current.head, whole.checked_out], [bottom, top, null])
})

test('a pull request from a fork\'s `main` is not the `main` checked out here', () => {
  const { bottom, middle } = threeLayers()
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'main'), forked({ ...pullRequest(12, 'middle', 'bottom'), headRefName: 'main' })] })
  git('checkout', '-q', 'main')

  const whole = shownWhole('--pr', '12')

  assert.deepEqual([whole.current.branch, whole.current.head, whole.current.base, whole.checked_out], ['someone:main', middle, bottom, null])
})

test('a branch that stands alone has no whole stack', () => {
  git('checkout', '-qb', 'alone')
  commit({ 'a.ts': 'const a = 1\n' })

  assert.equal(shownWhole(), null)
})

test('the whole stack ends below a layer that cannot be fetched', () => {
  const { middle } = threeLayers()
  answerGh({ pullRequests: [...chainOfTwo(), { ...pullRequest(13, 'elsewhere', 'middle'), headRefOid: 'f'.repeat(40) }] })

  const whole = shownWhole()

  assert.equal(whole.current.head, middle)
  assert.match(whole.notes[0], /elsewhere could not be fetched/)
})

test('a stack with a layer below that cannot be fetched is not read as a whole', () => {
  threeLayers()
  const unread = { ...pullRequest(11, 'elsewhere', 'main'), headRefOid: 'f'.repeat(40) }
  answerGh({ pullRequests: [unread, pullRequest(12, 'middle', 'elsewhere'), pullRequest(13, 'top', 'middle')] })

  assert.equal(shownWhole(), null)
})

test('a pull request asked about from an unrelated commit is read at its own head', () => {
  const { top } = threeLayers()
  git('checkout', '-q', '--detach', 'main')
  answerGh({ pullRequests: chainOfThree() })

  assert.equal(shownWhole('--pr', '13').current.head, top)
})

test('a tag named like the trunk does not move where the stack starts', () => {
  git('tag', 'main')
  commit({ 'base.ts': 'const base = 1\n' })
  threeLayers()
  answerGh({ pullRequests: chainOfThree() })

  assert.equal(shownWhole().trunk_base, tipOf('main'))
})

test('commits a layer took from the trunk are not named as missing from the top', () => {
  threeLayers()
  git('checkout', '-q', 'main')
  commit({ 'base.ts': 'const base = 1\n' })
  git('checkout', '-q', 'bottom')
  git('merge', '-q', '--no-edit', 'main')
  answerGh({ pullRequests: chainOfThree() })

  assert.ok(shownWhole().notes.includes('1 commit of bottom not in top, so not reviewed'))
})

test('a layer above one that cannot be fetched is not reviewed either', () => {
  threeLayers()
  const unread = { ...pullRequest(12, 'elsewhere', 'bottom'), headRefOid: 'f'.repeat(40) }
  answerGh({ pullRequests: [pullRequest(11, 'bottom', 'main'), unread, pullRequest(13, 'top', 'elsewhere')] })

  assert.equal(shownWhole('--pr', '11'), null)
})

test('commits the top never took in are named as not reviewed', () => {
  threeLayers()
  commit({ 'b.ts': 'const b = 9\n' })
  answerGh({ pullRequests: chainOfThree() })

  assert.ok(shownWhole().notes.includes('1 commit of middle not in top, so not reviewed'))
})

test('each place goes to the layer that introduced its lines, with the lines as that layer has them', () => {
  git('checkout', '-qb', 'bottom')
  commit({ 'a.ts': 'one\ntwo\n' })
  git('checkout', '-qb', 'middle')
  commit({ 'a.ts': 'zero\none\n  two\n' })
  git('checkout', '-qb', 'top')
  commit({ 'a.ts': 'minus\nzero\none\n  two\n' })
  answerGh({ pullRequests: chainOfThree() })

  const [introduced, indented, mixed, adjacent] = assigned(['L3', 'L4', 'L1-3', 'L3-4'])

  assert.deepEqual(introduced.layers, [{ number: 1, branch: 'bottom', pr: 11, lines: 'L3', lines_at_head: 'L1' }])
  assert.deepEqual(indented.layers.map(({ branch }) => branch), ['bottom'])
  assert.deepEqual(mixed.layers.map(({ branch, lines, lines_at_head: atHead }) => [branch, lines, atHead]), [['bottom', 'L3', 'L1'], ['middle', 'L2', 'L1'], ['top', 'L1', 'L1']])
  assert.deepEqual([adjacent.layers[0].lines, adjacent.layers[0].lines_at_head], ['L3-4', 'L1-2'])
})

test('a renamed file counts once in the size of the whole stack', () => {
  commit({ 'old.ts': 'one\ntwo\n' })
  git('checkout', '-qb', 'bottom')
  git('mv', 'old.ts', 'new.ts')
  git('commit', '-qm', 'rename')
  git('checkout', '-qb', 'middle')
  commit({ 'b.ts': 'const b = 1\n' })
  answerGh({ pullRequests: chainOfTwo() })

  assert.equal(shownWhole().files, 2)
})

test('a place in a file the layer had under another name has no lines there', () => {
  git('checkout', '-qb', 'bottom')
  commit({ 'old.ts': 'one\ntwo\n' })
  git('checkout', '-qb', 'middle')
  git('mv', 'old.ts', 'a.ts')
  git('commit', '-qm', 'rename')
  answerGh({ pullRequests: chainOfTwo() })

  assert.deepEqual(assigned(['L1'])[0].layers, [{ number: 1, branch: 'bottom', pr: 11, lines: 'L1', lines_at_head: null }])
})

test('a commit merged up from the layer below still belongs to the layer below', () => {
  threeLayers()
  git('checkout', '-q', 'bottom')
  commit({ 'a.ts': 'const a = 1\nconst late = 1\n' })
  for (const [child, parent] of [['middle', 'bottom'], ['top', 'middle']]) {
    git('checkout', '-q', child)
    git('merge', '-q', '--no-edit', parent)
  }
  answerGh({ pullRequests: chainOfThree() })

  assert.deepEqual(branchesOf(assigned(['L2'])[0].layers), ['bottom'])
})

test('the old commits of an amended layer still belong to it', () => {
  threeLayers()
  amendBottom()
  answerGh({ pullRequests: chainOfThree() })

  assert.deepEqual(branchesOf(assigned(['L1'])[0].layers), ['bottom'])
})

test('the old commits of a layer amended two levels down still belong to it', () => {
  const { bottom } = threeLayers()
  amendBottom()
  git('rebase', '-q', '--onto', 'bottom', bottom, 'middle')
  answerGh({ pullRequests: chainOfThree() })

  assert.deepEqual(branchesOf(assigned(['L1'])[0].layers), ['bottom'])
})

test('the base `gh stack` recorded gives old commits to the amended layer once the reflog forgot them', () => {
  const { bottom, middle } = threeLayers()
  amendBottom()
  git('reflog', 'expire', '--expire=now', '--all')
  const layer = (name, base) => ({ name, head: tipOf(name), base, isMerged: false })
  answerGh({ stack: { trunk: 'main', currentBranch: 'middle', branches: [layer('bottom', tipOf('main')), layer('middle', bottom), layer('top', middle)] } })

  assert.deepEqual(branchesOf(assigned(['L1'])[0].layers), ['bottom'])
})

test('a layer merged into the trunk during the review keeps its places', () => {
  threeLayers()
  answerGh({ pullRequests: chainOfThree() })
  recordedWhole()
  git('branch', '-f', 'main', 'bottom')

  assert.deepEqual(branchesOf(assignedAsRecorded(['L1'])[0].layers), ['bottom'])
})

test('a place no layer introduced names the layers that change its file', () => {
  commit({ 'a.ts': 'one\ntwo\nthree\n' })
  git('checkout', '-qb', 'bottom')
  commit({ 'b.ts': 'const b = 1\n' })
  git('checkout', '-qb', 'middle')
  commit({ 'a.ts': 'one\nthree\n' })
  answerGh({ pullRequests: chainOfTwo() })

  assert.deepEqual(assigned(['L1', undefined]), [{ id: 1, layers: [], changed_by: ['middle'] }, { id: 2, layers: [], changed_by: ['middle'] }])
})

test('a review whose checkout is not the top of the stack records nothing', () => {
  threeLayers()
  answerGh({ pullRequests: chainOfThree() })
  writeScope({})

  assert.throws(() => review.run('stack_layers.mjs', 'record-whole', '--checkout', review.checkout), /the top of the stack moved/)
  assert.equal(scope().stack, undefined)
})

test('the record names the branch the user stands on, though the review reads the top elsewhere', () => {
  threeLayers()
  answerGh({ pullRequests: chainOfThree() })

  recordedWhole()

  assert.deepEqual([scope().stack.checked_out, scope().stack.current.branch], ['middle', 'top'])
})

test('places are not assigned in a review of one layer', () => {
  threeLayers()
  answerGh({ pullRequests: chainOfThree() })
  recorded()

  assert.throws(() => review.run('stack_layers.mjs', 'assign'), /records no whole stack/)
})

test('a file git cannot blame stops the assignment instead of leaving it without a layer', () => {
  threeLayers()
  answerGh({ pullRequests: chainOfThree() })
  git('config', 'blame.ignoreRevsFile', 'missing-file')

  assert.throws(() => assigned(['L1']), /missing-file/)
})

test('a dismissal this user recorded on the top layer counts for the whole stack', () => {
  threeLayers()
  git('checkout', '-q', 'top')
  dismissedHere(tipOf('middle'))
  rmSync(join(review.context, 'digests.json'))
  answerGh({ pullRequests: chainOfThree() })

  recordedWhole()
  review.run('dismissals.mjs', 'match')

  assert.deepEqual(readContext('dismissed.json').entries.map(({ id }) => id), ['a-magic-literal'])
})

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

function forked(pullRequest) {
  return { ...pullRequest, headRepositoryOwner: { login: 'someone' }, isCrossRepository: true }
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

function shownWhole(...args) {
  return JSON.parse(review.run('stack_layers.mjs', 'show', '--checkout', review.checkout, ...args)).whole
}

function recordedWhole() {
  const topCheckout = join(review.root, 'top')
  git('worktree', 'add', '-q', '--detach', topCheckout, shownWhole().current.head)
  writeScope({ checkout: topCheckout, base: tipOf('main') })
  review.run('stack_layers.mjs', 'record-whole', '--checkout', review.checkout)
}

function assigned(lines) {
  recordedWhole()
  return assignedAsRecorded(lines)
}

function assignedAsRecorded(lines) {
  writeFileSync(join(review.context, 'sites.json'), JSON.stringify(lines.map((cited, index) => ({ id: index + 1, path: 'a.ts', lines: cited }))))
  return JSON.parse(review.run('stack_layers.mjs', 'assign')).sites
}

function dismissedHere(base, ...args) {
  writeScope({ base, diff_args: [`${base}..HEAD`] })
  review.run('review_state.mjs', 'delta', ...args)
  writeFileSync(join(review.context, 'cr-report.md'), '**Tally:** 0 quality findings\n')
  review.run('review_state.mjs', 'save')

  const request = { path: 'a.ts', family: 'readability', rule: 'magic-literal', lines: 'L1', text: 'one', reason: 'Fixed by law.' }
  writeFileSync(join(review.context, 'dismiss.json'), JSON.stringify([request]))
  review.run('dismissals.mjs', 'record')
  commit({})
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
