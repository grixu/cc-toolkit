import { expect, test } from 'claude-code/testing'
import { forProvider, type Answers } from '../hooks/decision.ts'
import { CHANGE_QUESTIONS, CONFIDENT, FIELD_BUDGET, HEAD_LINES, changeTypesInput, changeTypesRequest, typesOf } from '../hooks/change-types.ts'
import { classifyChange } from '../hooks/register.ts'

const yes = 0.95
const no = 0.05
const answers = (p: Record<string, number>): Answers =>
  Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { type: 'binary', p: v }]))
const ALL_NO = { frontend: no, backend: no, database: no, tooling: no, migration: no, presentation_only: no, raw_html_output: no }

test('area types are recorded on a confident yes', () => {
  expect(typesOf(answers({ ...ALL_NO, frontend: yes, database: yes }), 0.8)).toEqual(['frontend', 'database'])
  expect(typesOf(answers({ ...ALL_NO, backend: 0.79 }), 0.8)).toEqual([])
  expect(typesOf(answers({ ...ALL_NO, backend: 0.8 }), 0.8)).toEqual(['backend'])
})

test('tooling needs a confident no on frontend and backend', () => {
  expect(typesOf(answers({ ...ALL_NO, tooling: yes }), 0.8)).toEqual(['tooling'])
  expect(typesOf(answers({ ...ALL_NO, tooling: yes, backend: 0.5 }), 0.8)).toEqual([])
  expect(typesOf(answers({ ...ALL_NO, tooling: yes, migration: yes }), 0.8)).toEqual(['migration'])
  const { frontend: _, ...noFrontend } = ALL_NO
  expect(typesOf(answers({ ...noFrontend, tooling: yes }), 0.8)).toEqual([])
})

test('presentation-only needs a confident no on raw HTML output', () => {
  expect(typesOf(answers({ ...ALL_NO, frontend: yes, presentation_only: yes }), 0.8)).toEqual(['frontend', 'presentation-only'])
  expect(typesOf(answers({ ...ALL_NO, frontend: yes, presentation_only: yes, raw_html_output: 0.3 }), 0.8)).toEqual(['frontend'])
})

test('migration is never a frontend file', () => {
  expect(typesOf(answers({ ...ALL_NO, database: yes, migration: yes }), 0.8)).toEqual(['database', 'migration'])
  expect(typesOf(answers({ ...ALL_NO, migration: yes, frontend: 0.5 }), 0.8)).toEqual([])
})

test('no answers give no types', () => {
  expect(typesOf({}, 0.8)).toEqual([])
})

test('every key the questions name is one the input can carry', () => {
  const input = changeTypesInput({ path: 'a.ts', diff: 'd', head: 'h', changedFiles: ['a.ts'] })
  const named = new Set(Object.values(CHANGE_QUESTIONS).flatMap((q) => [...JSON.stringify(q).matchAll(/`([\w.]+)`/g)].map((m) => m[1])))
  for (const key of named) expect([key, input[key] !== undefined]).toEqual([key, true])
})

test('blank fields are left out and long ones cut', () => {
  expect(Object.keys(changeTypesInput({ path: 'a.ts', diff: ' ', head: null }))).toEqual(['path'])
  expect((changeTypesInput({ path: 'a.ts', diff: 'x'.repeat(50_000) }).diff as string).length).toBe(FIELD_BUDGET.diff)
})

test('the diff questions are asked only over a whole diff', () => {
  const asked = (diff?: string | null) => Object.keys(changeTypesRequest({ path: 'a.vue', diff }).questions)
  expect(asked('@@ -1 +1 @@\n+x')).toContain('presentation_only')
  for (const diff of [null, '', 'x'.repeat(FIELD_BUDGET.diff + 1)]) {
    expect(asked(diff)).not.toContain('presentation_only')
    expect(asked(diff)).not.toContain('raw_html_output')
  }
})

const FILE = Array.from({ length: 200 }, (_, i) => `line ${i + 1}`).join('\n')

function fake(env: Record<string, string>, wire: (state: any) => Record<string, number> | number) {
  const sent: any[] = []
  const runs: { argv: string[]; cwd?: string }[] = []
  const $ = {
    env: { get: async (name: string) => env[name] },
    process: {
      run: async (argv: string[], init: { cwd?: string }) => {
        runs.push({ argv, cwd: init?.cwd })
        if (argv[0] === 'cat' && argv[2]?.startsWith('src/')) return { exitCode: 0, stdout: FILE, stderr: '' }
        if (argv[0] === 'git') return { exitCode: 0, stdout: '@@ -1 +1 @@\n+x\n', stderr: '' }
        return { exitCode: 1, stdout: '', stderr: 'no such file' }
      },
    },
    http: {
      fetch: async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body)
        sent.push(body)
        const a = wire(body.state)
        if (typeof a === 'number') return { ok: false, status: a, text: 'refused', headers: {} }
        const out = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, { noul: v }]))
        return { ok: true, status: 200, text: JSON.stringify({ model: 'jev-test', answers: out }) }
      },
    },
  }
  return { $, sent, runs }
}

const OPTIONS = { decision_backend: 'typesafe' }

test('each source file is classified from its diff and head, inside the checkout', async () => {
  const { $, sent, runs } = fake({ TYPESAFE_API_KEY: 'k' }, (state) =>
    state.path === 'src/vite.config.ts' ? { ...ALL_NO, tooling: yes } : { ...ALL_NO, backend: yes },
  )
  const result = await classifyChange(
    $,
    { checkout: '/work', diff_args: ['base...HEAD'], files: ['src/vite.config.ts', './src/api.ts'], changed_files: ['src/vite.config.ts', 'src/api.ts', 'README.md'] },
    OPTIONS,
  )
  expect(result.backend).toBe('typesafe')
  expect(result.confident).toBe(CONFIDENT.typesafe)
  expect(result.files.map((f) => [f.path, f.types])).toEqual([
    ['src/vite.config.ts', ['tooling']],
    ['src/api.ts', ['backend']],
  ])
  expect(sent[0].state.head.split('\n').length).toBe(HEAD_LINES)
  expect(sent[0].state.diff).toMatch(/\+x/)
  expect(sent[0].state.changed_files).toEqual(['src/vite.config.ts', 'src/api.ts', 'README.md'])
  expect(runs.every((r) => r.cwd === '/work')).toBe(true)
})

test('a review of named paths sends no diff', async () => {
  const { $, sent, runs } = fake({ TYPESAFE_API_KEY: 'k' }, () => ({ ...ALL_NO, frontend: yes, presentation_only: yes }))
  const result = await classifyChange($, { checkout: '/work', files: ['src/a.ts'] }, OPTIONS)
  expect(sent[0].state.diff).toBeUndefined()
  expect(result.files[0].types).toEqual(['frontend'])
  expect(runs.some((r) => r.argv[0] === 'git')).toBe(false)
})

test('a failed request or a bad path leaves that file with no types', async () => {
  const { $ } = fake({ TYPESAFE_API_KEY: 'k' }, (state) => (state.path === 'src/refused.ts' ? 422 : { ...ALL_NO, tooling: yes }))
  const result = await classifyChange($, { checkout: '/work', files: ['src/a.ts', 'src/refused.ts', '../etc/passwd', 'src/missing/../../x'] }, OPTIONS)
  expect(result.files.map((f) => f.types)).toEqual([['tooling'], [], [], []])
  expect(result.files.slice(1).every((f) => /^no answer:/.test(f.reason))).toBe(true)
})

test('file types are judged by the models the threshold was measured on, whatever Jev model the user picked', async () => {
  const jev = fake({ TYPESAFE_API_KEY: 'k' }, () => ALL_NO)
  const gemini = fake({ GEMINI_DECISIONS_API_KEY: 'g' }, () => ALL_NO)

  await classifyChange(jev.$, { checkout: '/work', files: ['src/a.ts'] }, { decision_backend: 'typesafe', typesafe_model: 'jev-latest' })
  await classifyChange(gemini.$, { checkout: '/work', files: ['src/a.ts'] }, { decision_backend: 'gemini' })

  expect(jev.sent[0].model).toBe('jev-1.16.0')
  expect(gemini.sent[0].model).toBe('gemini-decision-2')
})

test('each backend is asked its own wording of tooling and presentation-only, and the shared wording of the rest', () => {
  const request = changeTypesRequest({ path: 'a.vue', diff: '@@ -1 +1 @@\n+x' })

  const jev = forProvider(request, 'typesafe').questions
  const gemini = forProvider(request, 'gemini').questions

  for (const asked of [jev, gemini]) {
    expect(Object.keys(asked)).toEqual(Object.keys(CHANGE_QUESTIONS))
    expect(asked.tooling).not.toEqual(CHANGE_QUESTIONS.tooling)
    expect(asked.presentation_only).not.toEqual(CHANGE_QUESTIONS.presentation_only)
    expect(asked.frontend).toEqual(CHANGE_QUESTIONS.frontend)
  }
  expect(jev.tooling).not.toEqual(gemini.tooling)
})

test('auto with both keys classifies with Jev, the better backend in the eval', async () => {
  const { $ } = fake({ TYPESAFE_API_KEY: 'k', GEMINI_DECISIONS_API_KEY: 'g' }, () => ALL_NO)

  const result = await classifyChange($, { checkout: '/work', files: ['src/a.ts'] }, { decision_backend: 'auto' })

  expect(result.backend).toBe('typesafe')
})

test('a backend named in the call overrides auto', async () => {
  const { $ } = fake({ TYPESAFE_API_KEY: 'k', GEMINI_DECISIONS_API_KEY: 'g' }, () => ALL_NO)

  const result = await classifyChange($, { checkout: '/work', files: ['src/a.ts'], backend: 'gemini' }, { decision_backend: 'auto' })

  expect(result.backend).toBe('gemini')
})

test('a relative checkout or an empty list is refused', async () => {
  const { $ } = fake({ TYPESAFE_API_KEY: 'k' }, () => ALL_NO)
  const message = (input) => classifyChange($, input, OPTIONS).then(() => '', (e: Error) => e.message)
  expect(await message({ checkout: 'work', files: ['src/a.ts'] })).toMatch(/absolute/)
  expect(await message({ checkout: '/work', files: [] })).toMatch(/empty/)
})
