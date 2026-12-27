import { expect, test } from 'claude-code/testing'
import { CONCURRENCY, INPUT_CHAR_LIMIT, TRUNCATION_MARKER, judge, parseCall } from '../hooks/panel.ts'
import { limiter } from '../hooks/decision.ts'
import { register } from '../hooks/register.ts'

type Wire = { noul?: number; score?: number; choice?: string; probabilities?: Record<string, number> }
type Backend = Wire | number

const PAGE_TEXT = 'SECRET-PAGE-TEXT the runner pool scales to 1000 jobs'
const SUPPORT = { type: 'binary', text: 'Does the span support the claim?', criteria: 'Yes only when the span states it.' }
const SIZES = { S: 'One fact.', M: 'A paragraph.', L: 'A section.' }
const SIZE_QUESTION = { type: 'choice', text: 'How large is the claim?', options: SIZES }
const BOTH_KEYS = { TYPESAFE_API_KEY: 'k', GEMINI_DECISIONS_API_KEY: 'g', HOME: '/home/u' }

// `typesafe` and `gemini` are what each backend answers to the one question, or an HTTP status that refuses it.
function fake(env: Record<string, string>, answers: { typesafe?: Backend; gemini?: Backend }) {
  const sent: { backend: 'typesafe' | 'gemini'; body: any }[] = []
  const runs: string[][] = []
  let inFlight = 0
  let peak = 0
  const $ = {
    env: { get: async (name: string) => env[name] },
    process: {
      run: async (argv: string[]) => {
        runs.push(argv)
        return { exitCode: 0, stdout: '', stderr: '' }
      },
    },
    http: {
      fetch: async (url: string, init: { body: string }) => {
        const backend = url.includes('generativelanguage') ? 'gemini' : 'typesafe'
        sent.push({ backend, body: JSON.parse(init.body) })
        inFlight++
        peak = Math.max(peak, inFlight)
        await Promise.resolve().then(() => Promise.resolve())
        inFlight--
        const answer = answers[backend]
        if (typeof answer === 'number') return { ok: false, status: answer, text: 'refused', headers: {} }
        return { ok: true, status: 200, text: JSON.stringify({ model: 'jev-test', answers: { answer } }) }
      },
    },
  }
  return { $, sent, runs, peak: () => peak }
}

const UNCALIBRATED = { kind: 'consistency' }
const COVERAGE = { kind: 'coverage' }

const limits = () => ({ typesafe: limiter(CONCURRENCY), gemini: limiter(CONCURRENCY) })
const ask = ($, question: object, extra: Record<string, unknown> = {}, input = PAGE_TEXT, options = {}) =>
  judge($, parseCall({ kind: 'support', input, question, claim_id: 'c1', ...extra }), options, limits())

function loggedLine(runs: string[][]) {
  const append = runs.find((argv) => argv[0] === 'sh' && argv[3] === 'sh')
  return { path: append?.[4], line: append?.[5] }
}

test('both backends accepting a claim agree and accept it', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.8 } })
  const out = await ask($, SUPPORT)
  expect(out.verdict).toBe('agree')
  expect(out.decision).toBe('accepted')
  expect(out.claim_id).toBe('c1')
  expect(out.backends.typesafe.p).toBe(0.9)
  expect(out.backends.gemini.p).toBe(0.8)
  expect(out.thresholds).toEqual({ typesafe: { reject: -0.03, accept: 0.35 }, gemini: { reject: -0.025, accept: 0.1 } })
})

test('a support claim both backends score 0 goes to refuters instead of being rejected', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0 }, gemini: { noul: 0.01 } })
  const out = await ask($, SUPPORT)
  expect([out.verdict, out.decision]).toEqual(['band', 'undecided'])
})

test('a support score Gemini accepts and Jev holds in its band leaves the claim undecided', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.2 }, gemini: { noul: 0.2 } })
  const out = await ask($, SUPPORT)
  expect([out.verdict, out.decision]).toEqual(['band', 'undecided'])
})

test('a lone Gemini needs a higher support score than Gemini beside Jev', async () => {
  const pair = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.2 } })
  expect((await ask(pair.$, SUPPORT)).decision).toBe('accepted')

  const alone = fake({ GEMINI_DECISIONS_API_KEY: 'g', HOME: '/home/u' }, { gemini: { noul: 0.2 } })
  const unsure = await ask(alone.$, SUPPORT)
  expect([unsure.verdict, unsure.decision]).toEqual(['single', 'undecided'])
  expect(unsure.thresholds.gemini.accept).toBe(0.3125)
})

test('kinds without calibration keep the default cutoffs', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.8 } })
  const out = await ask($, SUPPORT, UNCALIBRATED)
  expect(out.thresholds).toEqual({ typesafe: { reject: 0.35, accept: 0.65 }, gemini: { reject: 0.35, accept: 0.65 } })
})

test('coverage both backends score just above their cutoffs is accepted', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.18 }, gemini: { noul: 0.31 } })

  const out = await ask($, SUPPORT, COVERAGE)

  expect([out.verdict, out.decision]).toEqual(['agree', 'accepted'])
})

test('coverage both backends score as unmet is rejected', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.09 }, gemini: { noul: 0.09 } })

  const out = await ask($, SUPPORT, COVERAGE)

  expect([out.verdict, out.decision]).toEqual(['agree', 'rejected'])
})

test('a lone backend never settles coverage', async () => {
  const { $ } = fake({ GEMINI_DECISIONS_API_KEY: 'g', HOME: '/home/u' }, { gemini: { noul: 0.95 } })

  const out = await ask($, SUPPORT, COVERAGE)

  expect([out.verdict, out.decision]).toEqual(['single', 'undecided'])
})

test('both backends rejecting agree and reject', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.1 }, gemini: { noul: 0.3 } })
  const out = await ask($, SUPPORT, UNCALIBRATED)
  expect([out.verdict, out.decision]).toEqual(['agree', 'rejected'])
})

test('opposite answers disagree and leave the decision open', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.1 } })
  const out = await ask($, SUPPORT, UNCALIBRATED)
  expect([out.verdict, out.decision]).toEqual(['disagree', 'undecided'])
})

test('an answer inside the band makes the panel undecided', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.55 } })
  const out = await ask($, SUPPORT, UNCALIBRATED)
  expect([out.verdict, out.decision]).toEqual(['band', 'undecided'])
})

test('a lone backend needs a wider margin than a pair does', async () => {
  const pair = fake(BOTH_KEYS, { typesafe: { noul: 0.7 }, gemini: { noul: 0.7 } })
  expect((await ask(pair.$, SUPPORT, UNCALIBRATED)).decision).toBe('accepted')

  const alone = fake({ TYPESAFE_API_KEY: 'k', HOME: '/home/u' }, { typesafe: { noul: 0.7 } })
  const unsure = await ask(alone.$, SUPPORT, UNCALIBRATED)
  expect([unsure.verdict, unsure.decision]).toEqual(['single', 'undecided'])
  expect(unsure.thresholds).toEqual({ typesafe: { reject: 0.25, accept: 0.75 } })

  const sure = fake({ GEMINI_DECISIONS_API_KEY: 'g', HOME: '/home/u' }, { gemini: { noul: 0.8 } })
  const accepted = await ask(sure.$, SUPPORT, UNCALIBRATED)
  expect([accepted.verdict, accepted.decision]).toEqual(['single', 'accepted'])
  expect(alone.sent.map((s) => s.backend)).toEqual(['typesafe'])
})

test('a backend that fails leaves the other one answering alone', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: 401 })
  const out = await ask($, SUPPORT)
  expect([out.verdict, out.decision]).toEqual(['single', 'accepted'])
  expect(out.backends.gemini.errorKind).toBe('auth')
  expect(out.backends.typesafe.error).toBeUndefined()
})

test('without a key nothing is sent and the verdict is none', async () => {
  const { $, sent, runs } = fake({ HOME: '/home/u' }, {})
  const out = await ask($, SUPPORT)
  expect([out.verdict, out.decision]).toEqual(['none', 'undecided'])
  expect(out.backends).toEqual({})
  expect(sent).toEqual([])
  expect(loggedLine(runs).line).toBeDefined()
})

test('when every backend fails the verdict is none', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: 403, gemini: 401 })
  const out = await ask($, SUPPORT)
  expect([out.verdict, out.decision]).toEqual(['none', 'undecided'])
  expect(Object.keys(out.backends)).toEqual(['typesafe', 'gemini'])
})

test('a key in the plugin options is ignored, so without one in the environment nothing is sent', async () => {
  const { $, sent } = fake({ HOME: '/home/u' }, { typesafe: { noul: 0.9 } })

  const out = await ask($, SUPPORT, {}, PAGE_TEXT, { typesafe_api_key: 'from-options' })

  expect(sent).toEqual([])
  expect(out.verdict).toBe('none')
})

test('the panel asks jev-1.16.0 and gemini-decision-2 whatever model the options name', async () => {
  const { $, sent } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.9 } })

  await ask($, SUPPORT, {}, PAGE_TEXT, { typesafe_model: 'jev-1.14.0', gemini_model: 'gemini-decision-1' })

  expect(sent.find((s) => s.backend === 'typesafe').body.model).toBe('jev-1.16.0')
  expect(sent.find((s) => s.backend === 'gemini').body.model).toBe('gemini-decision-2')
})

test('a size split picks the larger size', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { choice: 'S', probabilities: { S: 0.7, M: 0.2, L: 0.1 } }, gemini: { choice: 'L', probabilities: { S: 0.1, M: 0.2, L: 0.7 } } })
  const out = await ask($, SIZE_QUESTION, { kind: 'size' })
  expect([out.verdict, out.decision, out.choice]).toEqual(['disagree', 'choice', 'L'])
  expect(out.backends.typesafe.choice).toBe('S')
})

test('a size on which the backends agree is that size', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { choice: 'M', probabilities: {} }, gemini: { choice: 'M', probabilities: {} } })
  const out = await ask($, SIZE_QUESTION, { kind: 'size' })
  expect([out.verdict, out.decision, out.choice]).toEqual(['agree', 'choice', 'M'])
})

test('a choice split on anything but size stays undecided', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { choice: 'S', probabilities: {} }, gemini: { choice: 'L', probabilities: {} } })
  const out = await ask($, SIZE_QUESTION, { kind: 'coverage' })
  expect([out.verdict, out.decision, out.choice]).toEqual(['disagree', 'undecided', undefined])
})

test('a choice outside the options counts as a failed backend', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { choice: 'M', probabilities: {} }, gemini: { choice: 'XL', probabilities: {} } })
  const out = await ask($, SIZE_QUESTION, { kind: 'size' })
  expect([out.verdict, out.choice]).toEqual(['single', 'M'])
  expect(out.backends.gemini.errorKind).toBe('other')
})

test('a scale answer is judged as its expected level scaled to 0 to 1', async () => {
  const levels = ['none', 'weak', 'some', 'strong', 'full']
  const { $ } = fake(BOTH_KEYS, { typesafe: { score: 3.4 }, gemini: { score: 3.6 } })
  const out = await ask($, { type: 'scale', text: 'How complete?', options: levels }, { kind: 'completeness' })
  expect([out.verdict, out.decision]).toEqual(['agree', 'accepted'])
  expect(out.backends.typesafe).toMatchObject({ expected: 3.4, p: 0.85 })
})

test('an input beyond the limit is cut and marked before it is sent', async () => {
  const { $, sent } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.9 } })
  const out = await ask($, SUPPORT, {}, 'x'.repeat(INPUT_CHAR_LIMIT + 5000))
  expect(out.truncated).toBe(true)
  expect(out.input_chars).toBe(INPUT_CHAR_LIMIT + TRUNCATION_MARKER.length)
  const typesafeInput = sent.find((s) => s.backend === 'typesafe').body.state.input
  const geminiInput = JSON.parse(sent.find((s) => s.backend === 'gemini').body.input).input
  expect(typesafeInput.endsWith(TRUNCATION_MARKER)).toBe(true)
  expect(geminiInput).toBe(typesafeInput)
})

test('a short input travels whole, and the question carries its criteria', async () => {
  const { $, sent } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.9 } })
  const out = await ask($, SUPPORT)
  expect(out.truncated).toBe(false)
  expect(sent[0].body.state).toEqual({ input: PAGE_TEXT })
  expect(sent[0].body.questions.answer.instructions).toBe('Does the span support the claim?\n\nCriteria: Yes only when the span states it.')
})

test('every call appends one compare line with the answers and no page text', async () => {
  const { $, runs } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: 401 })
  await ask($, SUPPORT)
  const { path, line } = loggedLine(runs)
  const entry = JSON.parse(line)
  expect(path).toBe('/home/u/.cache/deep-research/compare.jsonl')
  expect(entry).toMatchObject({ kind: 'support', claim_id: 'c1', verdict: 'single', decision: 'accepted' })
  expect(entry.backends.typesafe.p).toBe(0.9)
  expect(entry.backends.gemini.error).toBe('auth')
  expect(typeof entry.ms).toBe('number')
  expect(line).not.toContain('SECRET-PAGE-TEXT')
  expect(line).not.toContain('Does the span support')
})

test('a log that cannot be written never costs the caller its verdict', async () => {
  const { $ } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.9 } })
  $.process.run = async () => {
    throw new Error('disk full')
  }
  expect((await ask($, SUPPORT)).verdict).toBe('agree')
})

test('each provider is held to its concurrency cap across calls', async () => {
  const { $, peak } = fake(BOTH_KEYS, { typesafe: { noul: 0.9 }, gemini: { noul: 0.9 } })
  const shared = limits()
  await Promise.all(Array.from({ length: 12 }, () => judge($, parseCall({ kind: 'support', input: PAGE_TEXT, question: SUPPORT }), {}, shared)))
  expect(peak()).toBeLessThanOrEqual(CONCURRENCY * 2)
  expect(peak()).toBeGreaterThan(CONCURRENCY)
})

test('a malformed call is refused with what to fix', () => {
  const bad = (raw: object) => () => parseCall({ kind: 'support', input: 'x', question: SUPPORT, ...raw })
  expect(bad({ kind: 'novelty' })).toThrow()
  expect(bad({ input: '  ' })).toThrow()
  expect(bad({ question: { type: 'binary' } })).toThrow()
  expect(bad({ question: { type: 'scale', text: 'q', options: ['only one'] } })).toThrow()
  expect(bad({ question: { type: 'choice', text: 'q', options: ['a', 'b'] } })).toThrow()
  expect(bad({ question: { type: 'rank', text: 'q' } })).toThrow()
})

test('the tool is registered even with no key, and a bad call answers verdict none', async () => {
  const handlers: Record<string, (...args: any[]) => any> = {}
  const registered: any[] = []
  const on = (name: string, ...rest: any[]) => {
    handlers[name] = rest[rest.length - 1]
    return { catch: () => {} }
  }
  register(on, {})
  const { $ } = fake({ HOME: '/home/u' }, {})
  await handlers['session.start']({ ...$, tool: { register: async (tool: any) => registered.push(tool) } }, {}, async () => ({}))
  expect(registered.map((t) => t.name)).toEqual(['research_judge'])
  expect(registered[0].inputSchema.required).toEqual(['kind', 'input', 'question'])

  const refused = JSON.parse((await handlers['tool.call']($, { kind: 'novelty' })).result)
  expect([refused.verdict, refused.decision]).toEqual(['none', 'undecided'])
  const unkeyed = JSON.parse((await handlers['tool.call']($, { kind: 'support', input: 'x', question: SUPPORT })).result)
  expect(unkeyed.verdict).toBe('none')
})
