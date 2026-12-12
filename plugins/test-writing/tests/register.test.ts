import { expect, test } from 'claude-code/testing'

const POINTER = 'Before planning, writing or changing tests, load the `test-writing:test-writing` skill with the Skill tool and apply its rules.'
const REFUSAL = { deny: POINTER + ' Then retry this edit.' }

test('adds the pointer to a prompt about tests', async ($, on) => {
  const seen = recordPrompts(on)

  await $.prompt.submit({ text: 'Napisz testy do discount.ts' })

  expect(seen[0].context).toEqual([POINTER])
})

for (const text of ['Przetestuj discount.ts', 'Otestuj discount.ts', 'add a spec for discount', 'add e2e coverage']) {
  test(`adds the pointer to the prompt "${text}"`, async ($, on) => {
    const seen = recordPrompts(on)

    await $.prompt.submit({ text })

    expect(seen[0].context).toEqual([POINTER])
  })
}

test('keeps the context another mod added to the prompt', async ($, on) => {
  const seen = recordPrompts(on)

  await $.prompt.submit({ text: 'write a test', context: ['from another mod'] })

  expect(seen[0].context).toEqual(['from another mod', POINTER])
})

test('adds no pointer once the skill is loaded', async ($, on) => {
  const seen = recordPrompts(on)
  on('tool.call', () => ({ result: 'ok' }))
  await $.tool.call({ tool: 'Skill', skill: 'test-writing:test-writing' })

  await $.prompt.submit({ text: 'write a test' })

  expect(seen[0].context).toBeUndefined()
})

test('leaves a prompt about something else unchanged', async ($, on) => {
  const seen = recordPrompts(on)

  await $.prompt.submit({ text: 'Show me the latest attestation' })

  expect(seen[0].context).toBeUndefined()
})

test('adds the pointer only once per session', async ($, on) => {
  const seen = recordPrompts(on)
  await $.prompt.submit({ text: 'write a test' })

  await $.prompt.submit({ text: 'and another test' })

  expect(seen[1].context).toBeUndefined()
})

test('refuses the first edit of a test file when the skill is not loaded', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/__tests__/zero.ts', content: '' })

  expect(answer).toEqual(REFUSAL)
})

test('lets the retried edit of a test file through', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

  expect(answer).toEqual({ result: 'ok' })
})

test('lets a test file edit through once the skill is loaded', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  await $.tool.call({ tool: 'Skill', skill: 'test-writing:test-writing' })

  const answer = await $.tool.call({ tool: 'Edit', file_path: '/repo/src/a.spec.ts', old_string: 'a', new_string: 'b' })

  expect(answer).toEqual({ result: 'ok' })
})

test('lets a test file edit through once the skill is loaded by its short name', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  await $.tool.call({ tool: 'Skill', skill: 'test-writing' })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

  expect(answer).toEqual({ result: 'ok' })
})

for (const name of ['test-writing', 'test-writing:test-writing']) {
  test(`lets a test file edit through once the user runs /${name}`, async ($, on) => {
    on('prompt.submit', (_$, e) => ({ text: e.text }))
    on('tool.call', () => ({ result: 'ok' }))
    await $.prompt.submit({ text: `/${name}`, command: { name, args: '' } })

    const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

    expect(answer).toEqual({ result: 'ok' })
  })
}

test('refuses a subagent separately from the main loop', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  await $.tool.call({ tool: 'Skill', skill: 'test-writing:test-writing' })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/a_test.go', content: '', agentId: 'sub-1' })

  expect(answer).toEqual(REFUSAL)
})

test('refuses the first test file edit even after a prompt got the pointer', async ($, on) => {
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('tool.call', () => ({ result: 'ok' }))
  await $.prompt.submit({ text: 'write a test' })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

  expect(answer).toEqual(REFUSAL)
})

for (const path of [
  '/repo/spec/models/user_spec.rb',
  '/repo/tests/test_user.py',
  '/repo/app/user_test.py',
  '/repo/src/test/kotlin/OrderTest.kt',
  '/repo/features/checkout.feature',
  '/repo/src/test/java/OrderServiceTest.java',
  '/repo/Tests/OrderTests.cs',
  '/repo/test/models/user_test.rb',
  '/repo/test/test_user.rb',
  '/repo/test/shop/order_test.exs',
  '/repo/tests/Unit/OrderTest.php',
  '/repo/tests/checkout.rs',
  '/repo/Tests/ShopTests/OrderTests.swift',
  '/repo/test/order_test.dart',
  '/repo/cypress/checkout.cy.ts',
]) {
  test(`refuses the first edit of ${path}`, async ($, on) => {
    on('tool.call', () => ({ result: 'ok' }))

    const answer = await $.tool.call({ tool: 'Write', file_path: path, content: '' })

    expect(answer).toEqual(REFUSAL)
  })
}

test('refuses again in a new conversation after session end', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  on('session.end', (_$, e) => ({ sessionId: e.sessionId }))
  await $.tool.call({ tool: 'Skill', skill: 'test-writing:test-writing' })
  await $.session.end({ sessionId: 's1' })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

  expect(answer).toEqual(REFUSAL)
})

test('refuses again after a compaction', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  on('session.compact', (_$, e) => ({ messages: e.messages }))
  await $.tool.call({ tool: 'Skill', skill: 'test-writing:test-writing' })
  await $.session.compact({ messages: [{ role: 'user', text: 'summary', toolUses: [] }] })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

  expect(answer).toEqual(REFUSAL)
})

for (const [what, trigger, outcome] of [
  ['a compaction computed ahead of time', 'precompute', { messages: [{ role: 'user', text: 'summary', toolUses: [] }] }],
  ['a skipped compaction', 'auto', { skip: 'vetoed' }],
] as const) {
  test(`keeps the loaded skill after ${what}`, async ($, on) => {
    on('tool.call', () => ({ result: 'ok' }))
    on('session.compact', () => outcome)
    await $.tool.call({ tool: 'Skill', skill: 'test-writing:test-writing' })
    await $.session.compact({ trigger, messages: [{ role: 'user', text: 'summary', toolUses: [] }] })

    const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

    expect(answer).toEqual({ result: 'ok' })
  })
}

test('leaves edits of an OpenAPI spec alone', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/api/openapi.spec.yaml', content: '' })

  expect(answer).toEqual({ result: 'ok' })
})

for (const [what, outcome] of [
  ['denied', { deny: 'not allowed' }],
  ['failed', { result: 'boom', isError: true }],
] as const) {
  test(`refuses the first edit of a test file after a ${what} skill load`, async ($, on) => {
    on('tool.call', (_$, e) => (e.tool === 'Skill' ? outcome : { result: 'ok' }))
    await $.tool.call({ tool: 'Skill', skill: 'test-writing:test-writing' })

    const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

    expect(answer).toEqual(REFUSAL)
  })
}

test('refuses the first edit of a test file made with Edit', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))

  const answer = await $.tool.call({ tool: 'Edit', file_path: '/repo/src/a.spec.ts', old_string: 'a', new_string: 'b' })

  expect(answer).toEqual(REFUSAL)
})

test('refuses the first edit of a test file made with MultiEdit', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))

  const answer = await $.tool.call({ tool: 'MultiEdit', file_path: '/repo/src/a.spec.ts', edits: [{ old_string: 'a', new_string: 'b' }] })

  expect(answer).toEqual(REFUSAL)
})

test('refuses the first edit of a test file after another skill was loaded', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  await $.tool.call({ tool: 'Skill', skill: 'other:skill' })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

  expect(answer).toEqual(REFUSAL)
})

test('lets a subagent edit a test file once it loads the skill itself', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  await $.tool.call({ tool: 'Skill', skill: 'test-writing:test-writing', agentId: 'sub-1' })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '', agentId: 'sub-1' })

  expect(answer).toEqual({ result: 'ok' })
})

test('refuses a subagent again after its own compaction', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  on('session.compact', (_$, e) => ({ messages: e.messages }))
  await $.tool.call({ tool: 'Skill', skill: 'test-writing:test-writing', agentId: 'sub-1' })
  await $.session.compact({ agentId: 'sub-1', messages: [{ role: 'user', text: 'summary', toolUses: [] }] })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '', agentId: 'sub-1' })

  expect(answer).toEqual(REFUSAL)
})

test('refuses once more in a new conversation when the last one was already refused', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  on('session.end', (_$, e) => ({ sessionId: e.sessionId }))
  await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })
  await $.session.end({ sessionId: 's1' })

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/a.test.ts', content: '' })

  expect(answer).toEqual(REFUSAL)
})

test('adds the pointer again in a new conversation', async ($, on) => {
  const seen = recordPrompts(on)
  on('session.end', (_$, e) => ({ sessionId: e.sessionId }))
  await $.prompt.submit({ text: 'write a test' })
  await $.session.end({ sessionId: 's1' })

  await $.prompt.submit({ text: 'write a test' })

  expect(seen[1].context).toEqual([POINTER])
})

test('leaves edits of production files alone', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))

  const answer = await $.tool.call({ tool: 'Write', file_path: '/repo/src/discount.ts', content: '' })

  expect(answer).toEqual({ result: 'ok' })
})

function recordPrompts(on) {
  const seen: { context?: readonly string[] }[] = []
  on('prompt.submit', (_$, e) => { seen.push(e); return { text: e.text } })
  return seen
}
