import { expect, test } from 'claude-code/testing'
import { extractJson, finalText, omp } from '../hooks/omp.ts'
import { exit, failure, ok, stubbedHost } from './host.ts'

const SPEC = { runDir: '/r/run1', dir: '/repo', write: false, prompt: 'Do it.', schemaPath: '/r/run1/schema.json', env: {} }

const MODELS = {
  models: [
    { provider: 'zai', id: 'glm-5.4', selector: 'zai/glm-5.4', thinking: ['low', 'high', 'max'] },
    { provider: 'minimax-code', id: 'MiniMax-M3.1-Flash', selector: 'minimax-code/MiniMax-M3.1-Flash', thinking: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { provider: 'zai', id: 'glm-4', selector: 'zai/glm-4', thinking: null },
  ],
}

const line = (event: unknown) => JSON.stringify(event)
const assistant = (text: string, stopReason = 'stop', extra = {}) =>
  line({ type: 'message_end', message: { role: 'assistant', stopReason, content: [{ type: 'text', text }], ...extra } })

test('a read-only run exposes only read tools under always-ask and leaves model and thinking to omp', () => {
  const { argv: all, env, cwd } = omp.invocation(SPEC)
  const argv = all.slice(0, -1)
  const prompt = all.at(-1)!
  expect(argv).toEqual([
    'omp', '-p', '--mode', 'json', '--no-session', '--no-title', '--cwd', '/repo',
    '--approval-mode', 'always-ask', '--tools', 'read,grep,glob',
    '--append-system-prompt', '/r/run1/schema.json', '--',
  ])
  expect(prompt).toStartWith('This run is read-only')
  expect(prompt).toEndWith('\n\nDo it.')
  expect(env).toEqual({})
  expect(cwd).toBe('/r/run1')
})

test('a write run is yolo with the full provider/model id and the thinking level', () => {
  const { argv } = omp.invocation({ ...SPEC, dir: '/r/run1/worktree', write: true, model: 'zai/glm-5.4', effort: 'high' })
  expect(argv.slice(6)).toEqual([
    '--cwd', '/r/run1/worktree', '--approval-mode', 'yolo', '--model', 'zai/glm-5.4', '--thinking', 'high',
    '--append-system-prompt', '/r/run1/schema.json', '--', 'Do it.',
  ])
  expect(argv).not.toContain('--tools')
})

test('the catalogue becomes one palette per provider, and a model without thinking has no efforts', async () => {
  const { $, on } = stubbedHost()
  on('process.run', ($, e) => (e.argv[1] === 'models' ? ok(JSON.stringify(MODELS)) : ok('omp/19.3.0\n')))
  expect(await omp.catalogue($)).toEqual([
    {
      provider: 'zai',
      models: [
        { id: 'zai/glm-5.4', hidden: false, efforts: ['low', 'high', 'max'] },
        { id: 'zai/glm-4', hidden: false, efforts: [] },
      ],
    },
    { provider: 'minimax-code', models: [{ id: 'minimax-code/MiniMax-M3.1-Flash', hidden: false, efforts: ['low', 'medium', 'high', 'xhigh', 'max'] }] },
  ])
})

test('an unreadable catalogue fails naming the omp version', async () => {
  const { $, on } = stubbedHost()
  on('process.run', ($, e) => (e.argv[1] === 'models' ? ok('{"data":[]}') : ok('omp/19.3.0\n')))
  expect(await failure(() => omp.catalogue($))).toContain('omp 19.3.0')
})

test('detection reads the version after the slash and reports a missing binary', async () => {
  const { $, on } = stubbedHost()
  let installed = true
  on('process.run', () => (installed ? ok('omp/19.3.0\n') : exit(127)))
  expect(await omp.detect($)).toEqual({ installed: true, version: '19.3.0' })
  installed = false
  expect(await omp.detect($)).toEqual({ installed: false })
})

test('login status is whether omp lists any model', async () => {
  const { $, on } = stubbedHost()
  let stdout = JSON.stringify(MODELS)
  on('process.run', () => ok(stdout))
  expect(await omp.loginStatus($, {})).toEqual({ loggedIn: true, fix: '! omp login' })
  stdout = '{"models":[]}'
  expect((await omp.loginStatus($, {})).loggedIn).toBe(false)
  stdout = 'No models available.'
  expect((await omp.loginStatus($, {})).loggedIn).toBe(false)
})

test('events map to progress kinds, and an errored assistant turn is a failure', () => {
  const events = [
    line({ type: 'session', id: 's' }),
    line({ type: 'message_end', message: { role: 'user', content: [{ type: 'text', text: 'Do it.' }] } }),
    line({ type: 'tool_execution_start', toolName: 'bash', args: { command: 'git log -1' } }),
    line({ type: 'tool_execution_start', toolName: 'read', args: { path: 'a.txt' } }),
    line({ type: 'message_end', message: { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall' }] } }),
    assistant('Looking.'),
    assistant('', 'error', { errorMessage: '429 rate limited' }),
    'not json',
  ].map((l) => omp.parseEvent(l))
  expect(events.map((e) => e && [e.kind, e.text])).toEqual([
    null,
    null,
    ['command', 'git log -1'],
    ['command', 'read a.txt'],
    null,
    ['message', 'Looking.'],
    ['failed', '429 rate limited'],
    null,
  ])
})

test('the final message is the last assistant reply, its JSON taken out of prose or a fence', () => {
  const envelope = '{"status":"done","summary":"s","result":null,"assumptions":[],"open_questions":[]}'
  expect(finalText([assistant('first'), assistant(envelope)].join('\n'))).toBe(envelope)
  expect(finalText(assistant(`I could not write.\n\n\`\`\`json\n${envelope}\n\`\`\``))).toBe(envelope)
  expect(finalText(assistant(envelope, 'aborted'))).toBe(null)
  expect(finalText(assistant('no json here'))).toBe(null)
  expect(finalText('')).toBe(null)
  expect(extractJson(`Result: ${envelope} done`)).toBe(envelope)
})

test('finalMessage reads the tail of events.jsonl', async () => {
  const { $, on } = stubbedHost()
  const text = assistant('{"status":"done"}')
  const reads: unknown[] = []
  on('fs.stat', () => ({ value: { size: text.length } }))
  on('fs.read', ($, e) => {
    reads.push(e)
    return { value: text }
  })
  expect(await omp.finalMessage($, '/r/run1')).toBe('{"status":"done"}')
  expect(reads[0]).toMatchObject({ path: '/r/run1/events.jsonl' })
})
