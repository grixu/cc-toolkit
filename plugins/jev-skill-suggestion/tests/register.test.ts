import { expect, test } from 'claude-code/testing'

const COMMANDS = [
  { name: 'pdf', description: 'Fill and merge PDF forms', source: 'user' },
  { name: 'commit', description: 'Create a git commit', source: 'user' },
  { name: 'help', description: 'Show help', source: 'builtin' },
]

const OK = { ok: true, status: 200, text: JSON.stringify({ answers: { which: { choice: 'none' } } }) }
const UNREADABLE = { ok: true, status: 200, text: JSON.stringify({ answers: {} }) }
const UNAUTHORIZED = { ok: false, status: 401, text: 'bad key' }

function session(on, env: Record<string, string>) {
  const seen = { logs: [] as string[], statuses: [] as string[], reply: OK, isSlow: false }
  on('env.get', ($, e) => ({ value: env[e.name] }))
  on('command.list', () => ({ value: COMMANDS }))
  on('fs.exists', () => ({ value: false }))
  on('session.cwd', () => ({ value: '/work' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('model.classify', () => ({ value: 'none' }))
  on('http.fetch', () => (seen.isSlow ? new Promise(() => {}) : { value: seen.reply }))
  on('clock.sleep', () => (seen.isSlow ? { value: undefined } : new Promise(() => {})))
  on('ui.log', ($, e) => {
    seen.logs.push(e.text)
    return { value: undefined }
  })
  on('ui.status', ($, e) => {
    seen.statuses.push(e.text)
    return { value: undefined }
  })
  on('prompt.submit', ($, e) => ({ text: e.text }))
  return seen
}

const ask = ($) => $.prompt.submit({ text: 'merge these two files', origin: { kind: 'human' } })

test('a working session shows its savings in the status and logs nothing', async ($, on) => {
  const seen = session(on, { TYPESAFE_API_KEY: 'k' })

  await ask($)

  expect(seen.statuses).toEqual(['on · 2 skills, 2 hidden · ~15 tokens saved'])
  expect(seen.logs).toEqual([])
})

test('a session without a key says so in the status only', async ($, on) => {
  const seen = session(on, {})

  await ask($)

  expect(seen.statuses).toEqual(['on (built-in classifier) · 2 skills, 2 hidden · ~15 tokens saved'])
  expect(seen.logs).toEqual([])
})

const OUTAGE = 'typesafe requests fail (401); no skills are suggested. Check TYPESAFE_API_KEY.'

test('a rejected key is logged once, however many prompts it fails', async ($, on) => {
  const seen = session(on, { TYPESAFE_API_KEY: 'k' })
  seen.reply = UNAUTHORIZED

  await ask($)
  await ask($)

  expect(seen.logs).toEqual([OUTAGE])
  expect(seen.statuses.at(-1)).toBe('not working: typesafe 401')
})

test('an answer without a decision counts as an outage', async ($, on) => {
  const seen = session(on, { TYPESAFE_API_KEY: 'k' })
  seen.reply = UNREADABLE

  await ask($)

  expect(seen.logs).toEqual(['typesafe requests fail (unreadable answer); no skills are suggested.'])
  expect(seen.statuses).toEqual(['not working: typesafe unreadable answer'])
})

test('an outage after a recovery is logged again', async ($, on) => {
  const seen = session(on, { TYPESAFE_API_KEY: 'k' })

  for (const reply of [UNAUTHORIZED, OK, UNAUTHORIZED]) {
    seen.reply = reply
    await ask($)
  }

  expect(seen.logs).toEqual([OUTAGE, OUTAGE])
})

test('slow answers are reported from the third in a row', async ($, on) => {
  const seen = session(on, { TYPESAFE_API_KEY: 'k' })
  seen.isSlow = true

  await ask($)
  await ask($)
  expect(seen.logs).toEqual([])

  await ask($)
  expect(seen.logs).toEqual(['typesafe requests fail (no answer within 800 ms); no skills are suggested.'])
})
