import { expect, mock, test } from 'claude-code/testing'
import {
  SKIP_FACTS,
  STORY_FACTS,
  THRESHOLDS,
  aggregateFacts,
  chooseGateBackends,
  decide,
  planStory,
  repositoryContext,
  storyIntent,
  storyQuestions,
} from '../hooks/story.ts'

const TOOL = 'mcp__dev-kit__story_signals'
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/decisions'
const FACTS = Object.keys(storyQuestions())

const ok = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '' } })
const fileDiff = (path: string, body: string) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,1 +1,2 @@\n${body}`

type File = { path: string; text?: string; binary?: boolean }

type Repository = { gh?: string; readme?: string }

function fakeGit(files: File[], lines: string[][] = [], repository: Repository = {}) {
  return ($, e) => {
    const argv: string[] = e.argv
    if (argv[0] === 'gh') return repository.gh ? ok(repository.gh) : { value: { exitCode: 1, stdout: '', stderr: 'gh: not logged in' } }
    if (argv[0] === 'sh') {
      lines.push(argv.slice(-2))
      return ok('')
    }
    const args = argv.slice(1)
    if (args[1] === '--show-toplevel') return ok('/work\n')
    if (args[0] === 'remote') return ok('git@github.com:acme/shop.git\n')
    if (args[0] === 'branch') return ok('feat/typo\n')
    if (args[0] === 'show') return repository.readme ? ok(repository.readme) : { value: { exitCode: 128, stdout: '', stderr: 'no README' } }
    if (args[0] === 'rev-parse' && args[1] === 'HEAD') return ok('abc123\n')
    if (args[0] === 'rev-parse') return { value: { exitCode: args[3] === 'origin/main^{commit}' ? 0 : 1, stdout: '', stderr: '' } }
    if (args[0] === 'log') return ok('fix: correct a typo\n\nThe greeting misspelled hello.\n\0')
    if (args.includes('--stat=200')) return ok(files.map((f) => ` ${f.path} | 1 +`).join('\n'))
    if (args.includes('--numstat')) return ok(files.map((f) => `${f.binary ? '-' : '1'}\t${f.binary ? '-' : '0'}\t${f.path}\0`).join(''))
    const pathspec = args[args.length - 1]
    return ok(files.find((f) => pathspec === `:(top,literal)${f.path}`)?.text ?? '')
  }
}

const wire = (p: Record<string, number>) => Object.fromEntries(FACTS.map((k) => [k, { noul: p[k] ?? 0.05 }]))
const jev = (p: Record<string, number>) => ({ status: 200, ok: true, headers: {}, text: JSON.stringify({ model: 'jev-1.16.0', answers: wire(p), usage: {} }) })
const gemini = (p: Record<string, number>) => ({ status: 200, ok: true, headers: {}, text: JSON.stringify({ answers: wire(p), usage: {} }) })
const denied = { status: 401, ok: false, headers: {}, text: 'no' }

const TYPO = [{ path: 'src/greeting.ts', text: fileDiff('src/greeting.ts', '-helo\n+hello') }]
const BODY = 'Fixes a typo in the greeting.\n\n## Code story\n\n[story](https://claude.ai/x)\n\n## Risk\n\n**low**'

test('the intent drops the generated sections pr-open adds and keeps what the author wrote', () => {
  const intent = storyIntent('fix: greeting typo', 'Why.\n\n## Proof\n\nshots\n\n## Testing\n\nRan it.\n\n## Risk\n\n**low**\n\n[PL-1]: https://x', 'c1')
  expect(intent.title).toBe('fix: greeting typo')
  expect(intent.description).toBe('Why.\n\n## Testing\n\nRan it.\n\n[PL-1]: https://x')
  expect(intent.commits).toBe('c1')
})

test('a generated section at any heading level is dropped up to the next heading at its level or above', () => {
  const body = 'Why.\n\n### Code story\n\n[story](https://claude.ai/x)\n\n### Testing\n\nRan it.\n\n## Proof\n\n### Screens\n\nshots\n\n## Notes\n\nKeep.'

  expect(storyIntent('t', body, 'c').description).toBe('Why.\n\n### Testing\n\nRan it.\n\n## Notes\n\nKeep.')
})

test('a change too large for the allowed requests is never sent', () => {
  const huge = Array.from({ length: 12 }, (_, i) => ({ path: `src/f${i}.ts`, text: fileDiff(`src/f${i}.ts`, '+' + 'x'.repeat(30_000)) }))
  expect(planStory(huge, 'stat').tooLarge).toBe(true)
  const small = planStory(TYPO, 'stat', storyIntent('t', 'd', 'c'))
  expect(small.tooLarge).toBe(false)
  if (!small.tooLarge) expect(small.states[0]).toMatchObject({ intent: { title: 't' }, diffstat: 'stat', files: ['src/greeting.ts'] })
})

test('the repository is described by its GitHub description when it has one', () => {
  const context = repositoryContext({ name: 'acme/site', description: 'Marketing site', topics: ['astro'], readme: '# Site\n\nOld text' })

  expect(context).toBe('acme/site\nMarketing site\nTopics: astro')
})

test('without a description the README opening stands in, without badges or markup', () => {
  const readme = '<p align="center"><img src="logo.png"></p>\n[![CI](https://x/badge.svg)](https://x)\n# Shop\n\nOnline store for garden tools.'

  expect(repositoryContext({ name: 'acme/shop', readme })).toBe('acme/shop\n# Shop\n\nOnline store for garden tools.')
})

test('a skip fact holds only as far as its weakest part, a story fact as far as its strongest', () => {
  const part = (skip: number, story: number) =>
    Object.fromEntries([
      ...Object.keys(SKIP_FACTS).map((k) => [k, { type: 'binary' as const, p: skip }]),
      ...Object.keys(STORY_FACTS).map((k) => [k, { type: 'binary' as const, p: story }]),
    ])
  const facts = aggregateFacts([part(0.9, 0.1), part(0.3, 0.7)])
  expect(facts.localized_fix).toBe(0.3)
  expect(facts.new_or_restructured_flow).toBe(0.7)
})

test('a story fact over its threshold wins over any skip fact', () => {
  const t = THRESHOLDS.gemini
  expect(decide({ localized_fix: 0.95, new_or_restructured_flow: 0.92 }, t)).toEqual({ story: true, reason: 'new_or_restructured_flow' })
  expect(decide({ localized_fix: 0.95, new_or_restructured_flow: 0.5 }, t)).toEqual({ story: false, reason: 'localized_fix' })
  expect(decide({ localized_fix: 0.6 }, t)).toEqual({ story: true, reason: 'no skip fact held' })
})

test('auto asks Gemini first and Jev only after it, while a named backend is the only one asked', () => {
  const both = { typesafe: 't', gemini: 'g' }
  expect(chooseGateBackends({}, both)).toEqual(['gemini', 'typesafe'])
  expect(chooseGateBackends({ decision_backend: 'auto' }, { typesafe: 't', gemini: '' })).toEqual(['typesafe'])
  expect(chooseGateBackends({ decision_backend: 'typesafe' }, both)).toEqual(['typesafe'])
})

test('both, which pr_risk uses for a side-by-side run, is read as auto by the gate', () => {
  expect(chooseGateBackends({ decision_backend: 'both' }, { typesafe: 't', gemini: 'g' })).toEqual(['gemini', 'typesafe'])
})

test('a named backend without its key, or no key at all, stops the gate', () => {
  expect(() => chooseGateBackends({ decision_backend: 'gemini' }, { typesafe: 't', gemini: '' })).toThrow(/no Gemini API key/)
  expect(() => chooseGateBackends({}, { typesafe: '', gemini: '' })).toThrow(/no Gemini API key.*; or no TypeSafe API key/)
})

test('skips the story for a typo, sending the intent without generated sections, and logs no diff text', async ($, on) => {
  mock.env(on, { TYPESAFE_API_KEY: 't', HOME: '/home/u' })
  const lines: string[][] = []
  on('process.run', fakeGit(TYPO, lines))
  const bodies: { model: string; state: Record<string, unknown>; questions: Record<string, { instructions: string }> }[] = []
  on('http.fetch', ($, e) => {
    bodies.push(JSON.parse(e.init.body))
    return { value: jev({ cosmetic_only: 0.95 }) }
  })

  const result = JSON.parse((await $.tool.call({ tool: TOOL, base: 'main', title: 'fix: greeting typo', description: BODY })).result)

  expect(result).toMatchObject({ story: false, reason: 'cosmetic_only', backend: 'typesafe', model: 'jev-1.16.0' })
  expect(bodies.length).toBe(1)
  expect(bodies[0].model).toBe('jev-1.16.0')
  expect(bodies[0].questions.tests_only.instructions).toContain('end-to-end page objects')
  expect(bodies[0].state.intent).toEqual({ title: 'fix: greeting typo', description: 'Fixes a typo in the greeting.', commits: 'fix: correct a typo\n\nThe greeting misspelled hello.' })
  expect(bodies[0].state.diff).toContain('+hello')
  expect(lines.length).toBe(1)
  expect(lines[0][0]).toBe('/home/u/.cache/dev-kit/story-gate.jsonl')
  expect(JSON.parse(lines[0][1])).toMatchObject({ repo: 'shop', branch: 'feat/typo', head: 'abc123', base: 'origin/main', story: false })
  expect(lines[0][1]).not.toContain('hello')
})

test('the request tells the model what the repository is for, from GitHub', async ($, on) => {
  mock.env(on, { GEMINI_API_KEY: 'g' })
  const gh = JSON.stringify({ nameWithOwner: 'acme/shop', description: 'Online store for garden tools', repositoryTopics: [{ name: 'ecommerce' }] })
  on('process.run', fakeGit(TYPO, [], { gh, readme: '# Shop\n\nOld text.' }))
  const states: Record<string, unknown>[] = []
  on('http.fetch', ($, e) => {
    states.push(JSON.parse(JSON.parse(e.init.body).input))
    return { value: gemini({}) }
  })

  await $.tool.call({ tool: TOOL, base: 'main' })

  expect(states[0].repository).toBe('acme/shop\nOnline store for garden tools\nTopics: ecommerce')
})

test('without gh the repository is named from its remote and described by its README', async ($, on) => {
  mock.env(on, { TYPESAFE_API_KEY: 't' })
  on('process.run', fakeGit(TYPO, [], { readme: '# Shop\n\nOnline store for garden tools.' }))
  const bodies: { state: Record<string, unknown> }[] = []
  on('http.fetch', ($, e) => {
    bodies.push(JSON.parse(e.init.body))
    return { value: jev({}) }
  })

  await $.tool.call({ tool: TOOL, base: 'main' })

  expect(bodies[0].state.repository).toBe('acme/shop\n# Shop\n\nOnline store for garden tools.')
})

test('with both keys Gemini alone decides, on its own wording and thresholds', async ($, on) => {
  mock.env(on, { TYPESAFE_API_KEY: 't', GEMINI_API_KEY: 'g' })
  on('process.run', fakeGit(TYPO))
  const asked: { url: string; body: { model: string; questions: Record<string, { instructions: string }> } }[] = []
  on('http.fetch', ($, e) => {
    asked.push({ url: e.url, body: JSON.parse(e.init.body) })
    // 0.8 clears Jev's 0.7 but not Gemini's 0.875.
    return { value: gemini({ localized_fix: 0.8 }) }
  })

  const result = JSON.parse((await $.tool.call({ tool: TOOL, base: 'main' })).result)

  expect(result).toMatchObject({ story: true, reason: 'no skip fact held', backend: 'gemini', model: 'gemini-decision-2' })
  expect(asked.map((a) => a.url)).toEqual([GEMINI])
  expect(asked[0].body.model).toBe('gemini-decision-2')
  expect(asked[0].body.questions.tests_only.instructions).toContain('Is every change in')
})

test('with Gemini down, Jev decides on its own thresholds and the failure is named', async ($, on) => {
  mock.env(on, { TYPESAFE_API_KEY: 't', GEMINI_API_KEY: 'g' })
  on('process.run', fakeGit(TYPO))
  on('http.fetch', ($, e) => ({ value: e.url === GEMINI ? denied : jev({ localized_fix: 0.75 }) }))

  const result = JSON.parse((await $.tool.call({ tool: TOOL, base: 'main' })).result)

  expect(result).toMatchObject({ story: false, reason: 'localized_fix', backend: 'typesafe' })
  expect(result.failed).toEqual([{ backend: 'gemini', error: expect.stringMatching(/Gemini rejected the API key/) }])
})

test('a Gemini answer missing a fact hands the decision to Jev', async ($, on) => {
  mock.env(on, { TYPESAFE_API_KEY: 't', GEMINI_API_KEY: 'g' })
  on('process.run', fakeGit(TYPO))
  const partial = { status: 200, ok: true, headers: {}, text: JSON.stringify({ answers: { cosmetic_only: { noul: 0.9 } }, usage: {} }) }
  on('http.fetch', ($, e) => ({ value: e.url === GEMINI ? partial : jev({ cosmetic_only: 0.95 }) }))

  const result = JSON.parse((await $.tool.call({ tool: TOOL, base: 'main' })).result)

  expect(result).toMatchObject({ story: false, reason: 'cosmetic_only', backend: 'typesafe', failed: [{ backend: 'gemini' }] })
})

test('a new flow keeps the story whatever the skip facts say', async ($, on) => {
  mock.env(on, { GEMINI_API_KEY: 'g' })
  on('process.run', fakeGit(TYPO))
  on('http.fetch', () => ({ value: gemini({ localized_fix: 0.99, new_or_restructured_flow: 0.95 }) }))

  const result = JSON.parse((await $.tool.call({ tool: TOOL, base: 'main' })).result)

  expect(result).toMatchObject({ story: true, reason: 'new_or_restructured_flow', backend: 'gemini' })
})

test('with every backend failing, the gate is unavailable with each reason', async ($, on) => {
  mock.env(on, { TYPESAFE_API_KEY: 't', GEMINI_API_KEY: 'g' })
  on('process.run', fakeGit(TYPO))
  on('http.fetch', () => ({ value: denied }))

  const out = await $.tool.call({ tool: TOOL, base: 'main' })

  expect(out.result).toMatch(/^Story gate unavailable: Gemini: .*; TypeSafe: /)
})
