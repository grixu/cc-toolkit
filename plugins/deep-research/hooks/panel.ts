import { DecisionError, ask, type Answer, type Limit, type ProviderName, type Question } from './decision.ts'
import { PROVIDER_NAMES, appendLine, createProvider, providerKeys } from './providers/index.ts'

export const KINDS = ['size', 'support', 'coverage', 'completeness', 'consistency'] as const
export type Kind = (typeof KINDS)[number]

export const CONCURRENCY = 4
// Far below Gemini's 262,144-token cap, which rejects a request outright.
export const INPUT_CHAR_LIMIT = 200_000
export const TRUNCATION_MARKER = '\n[truncated]'

const QUESTION_KEY = 'answer'
// The support cutoffs were fitted on Jev 1.16; the shared provider still defaults to an older Jev.
export const JEV_MODEL = 'jev-1.16.0'
export const GEMINI_PANEL_MODEL = 'gemini-decision-2'
const COMPARE_LOG = '.cache/deep-research/compare.jsonl'

type Cutoffs = { center: number; band: number; singleBand: number }

// Gemini Decision 2 reads criteria literally, so its numbers are calibrated apart from Jev's. A lone backend has nobody to
// check it, hence the wider band. Support cutoffs come from 216 labelled claims (jev-1.16.0, gemini-decision-2): true
// claims whose quote needs arithmetic or another page score near 0 like false ones, so support never auto-rejects
// (reject stays below 0, which Jev answers exactly) and only accepts. Coverage cutoffs come from 82 model-labelled
// milestone items (jev-1.16.0, gemini-decision-2): met items score near 0.55 and unmet ones near 0.09 on both backends,
// and neither backend alone reaches 0.9 accuracy, so a lone backend never settles coverage. The other kinds are not
// calibrated yet.
export const THRESHOLDS: Record<'support' | 'coverage' | 'default', Record<ProviderName, Cutoffs>> = {
  support: {
    typesafe: { center: 0.16, band: 0.19, singleBand: 0.19 },
    gemini: { center: 0.0375, band: 0.0625, singleBand: 0.275 },
  },
  coverage: {
    typesafe: { center: 0.1625, band: 0.0125, singleBand: 1 },
    gemini: { center: 0.2625, band: 0.0375, singleBand: 1 },
  },
  default: {
    typesafe: { center: 0.5, band: 0.15, singleBand: 0.25 },
    gemini: { center: 0.5, band: 0.15, singleBand: 0.25 },
  },
}

export type Call = { kind: Kind; claimId?: string; input: string; question: Question }
export type Verdict = 'agree' | 'disagree' | 'band' | 'single' | 'none'
export type Decision = 'accepted' | 'rejected' | 'choice' | 'undecided'
type Side = 'accept' | 'reject' | 'band'
type Reading = { score?: number; choice?: string }
type Readings = Partial<Record<ProviderName, Reading>>
type Panel = {
  verdict: Verdict
  decision: Decision
  choice?: string
  thresholds: Partial<Record<ProviderName, { reject: number; accept: number }>>
}
type BackendResult = {
  model?: string
  ms: number
  p?: number
  expected?: number
  choice?: string
  probabilities?: Record<string, number>
  error?: string
  errorKind?: string
}

export function parseCall(raw): Call {
  if (!(KINDS as readonly unknown[]).includes(raw?.kind)) throw new Error(`\`kind\` must be ${KINDS.join(', ')}`)
  if (typeof raw.input !== 'string' || !raw.input.trim()) throw new Error('`input` must be the text to judge')
  return {
    kind: raw.kind,
    claimId: typeof raw.claim_id === 'string' ? raw.claim_id : undefined,
    input: raw.input,
    question: parseQuestion(raw.question),
  }
}

function parseQuestion(raw): Question {
  const text = typeof raw?.text === 'string' ? raw.text.trim() : ''
  if (!text) throw new Error('`question.text` is required')
  const criteria = typeof raw.criteria === 'string' ? raw.criteria.trim() : ''
  const instructions = criteria ? `${text}\n\nCriteria: ${criteria}` : text

  if (raw.type === 'binary') return { type: 'binary', instructions }
  if (raw.type === 'scale') {
    if (!Array.isArray(raw.options) || raw.options.length < 2 || !raw.options.every(isText))
      throw new Error('a scale question needs `options`: at least two level descriptions, lowest first')
    return { type: 'scale', instructions, levels: raw.options }
  }
  if (raw.type === 'choice') {
    const options = raw.options
    if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).length < 2 || !Object.values(options).every(isText))
      throw new Error('a choice question needs `options`: at least two keys with a description each, smallest first')
    return { type: 'choice', instructions, options }
  }
  throw new Error('`question.type` must be binary, scale or choice')
}

const isText = (value: unknown) => typeof value === 'string' && value.trim() !== ''

// One call is one claim, so the panel never mixes contexts; `limits` is shared by every call to hold each provider to a
// fixed number of requests in flight.
export async function judge($, call: Call, options, limits: Record<ProviderName, Limit>) {
  const started = Date.now()
  const keys = await providerKeys($)
  const names = PROVIDER_NAMES.filter((name) => keys[name])
  const sent = clip(call.input)
  const request = { input: { input: sent.text }, questions: { [QUESTION_KEY]: call.question } }

  const asked = await Promise.all(
    names.map(async (name) => {
      const begun = Date.now()
      try {
        const response = await ask($, createProvider(name, keys, { ...options, typesafe_model: options?.typesafe_model || JEV_MODEL, gemini_model: GEMINI_PANEL_MODEL }), request, limits[name])
        const reading = readAnswer(call.question, response.answers[QUESTION_KEY])
        return { name, reading, result: present(call.question, response.answers[QUESTION_KEY], response.model, Date.now() - begun) }
      } catch (error) {
        return { name, reading: undefined, result: failed(error, Date.now() - begun) }
      }
    }),
  )

  const readings: Readings = {}
  const backends: Partial<Record<ProviderName, BackendResult>> = {}
  for (const { name, reading, result } of asked) {
    backends[name] = result
    if (reading) readings[name] = reading
  }

  const panel = decide(call, readings)
  const answer = {
    kind: call.kind,
    claim_id: call.claimId,
    verdict: panel.verdict,
    decision: panel.decision,
    ...(panel.choice === undefined ? {} : { choice: panel.choice }),
    backends,
    thresholds: panel.thresholds,
    truncated: sent.truncated,
    input_chars: sent.text.length,
    ms: Date.now() - started,
  }
  await logComparison($, answer)
  return answer
}

export function decide(call: Call, readings: Readings): Panel {
  const names = PROVIDER_NAMES.filter((name) => readings[name])
  if (!names.length) return { verdict: 'none', decision: 'undecided', thresholds: {} }
  return call.question.type === 'choice' ? decideChoice(call, readings, names) : decideScore(call.kind, readings, names)
}

function decideScore(kind: Kind, readings: Readings, names: ProviderName[]): Panel {
  const single = names.length === 1
  const thresholds = Object.fromEntries(names.map((name) => [name, cutoffs(kind, name, single)]))
  const sides = names.map((name) => sideOf(readings[name].score, thresholds[name]))
  const settled = sides.every((side) => side !== 'band') ? sides[0] : 'band'
  const unanimous = sides.every((side) => side === settled)

  return {
    verdict: single ? 'single' : sides.includes('band') ? 'band' : unanimous ? 'agree' : 'disagree',
    decision: unanimous && settled !== 'band' ? (settled === 'accept' ? 'accepted' : 'rejected') : 'undecided',
    thresholds,
  }
}

function decideChoice(call: Call, readings: Readings, names: ProviderName[]): Panel {
  const choices = names.map((name) => readings[name].choice)
  if (choices.every((choice) => choice === choices[0]))
    return { verdict: names.length === 1 ? 'single' : 'agree', decision: 'choice', choice: choices[0], thresholds: {} }
  if (call.kind !== 'size') return { verdict: 'disagree', decision: 'undecided', thresholds: {} }

  const order = Object.keys((call.question as { options: Record<string, string> }).options)
  const larger = choices.reduce((best, choice) => (order.indexOf(choice) > order.indexOf(best) ? choice : best))
  return { verdict: 'disagree', decision: 'choice', choice: larger, thresholds: {} }
}

function cutoffs(kind: Kind, name: ProviderName, single: boolean) {
  const { center, band, singleBand } = (kind === 'support' || kind === 'coverage' ? THRESHOLDS[kind] : THRESHOLDS.default)[name]
  const width = single ? singleBand : band
  return { reject: center - width, accept: center + width }
}

function sideOf(score: number, { reject, accept }: { reject: number; accept: number }): Side {
  if (score >= accept) return 'accept'
  if (score <= reject) return 'reject'
  return 'band'
}

function clip(text: string): { text: string; truncated: boolean } {
  if (text.length <= INPUT_CHAR_LIMIT) return { text, truncated: false }
  return { text: text.slice(0, INPUT_CHAR_LIMIT) + TRUNCATION_MARKER, truncated: true }
}

// A scale reads as its expected level scaled to 0..1, so it meets the same cutoffs as a binary p.
function readAnswer(question: Question, answer: Answer | undefined): Reading {
  if (question.type === 'binary' && answer?.type === 'binary') return { score: answer.p }
  if (question.type === 'scale' && answer?.type === 'scale') return { score: answer.expected / (question.levels.length - 1) }
  if (question.type === 'choice' && answer?.type === 'choice') {
    if (!(answer.choice in question.options)) throw new Error(`answered "${answer.choice}", which is not an option`)
    return { choice: answer.choice }
  }
  throw new Error('returned no answer of the asked type')
}

function present(question: Question, answer: Answer, model: string, ms: number): BackendResult {
  if (answer.type === 'binary') return { model, ms, p: answer.p }
  if (answer.type === 'scale') return { model, ms, expected: answer.expected, p: answer.expected / ((question as { levels: unknown[] }).levels.length - 1) }
  return { model, ms, choice: (answer as { choice: string }).choice, probabilities: (answer as { probabilities: Record<string, number> }).probabilities }
}

function failed(error: unknown, ms: number): BackendResult {
  return {
    ms,
    error: error instanceof Error ? error.message : String(error),
    errorKind: error instanceof DecisionError ? error.kind : 'other',
  }
}

// The log keeps every pair so the backends' agreement can be measured later; it holds no page text, question or error body.
async function logComparison($, answer: { kind: string; claim_id?: string; verdict: string; decision: string; choice?: string; backends: Partial<Record<ProviderName, BackendResult>>; ms: number }) {
  const home = String((await $.env.get('HOME')) ?? '').trim()
  if (!home) return
  const backends = Object.fromEntries(
    Object.entries(answer.backends).map(([name, { ms, p, expected, choice, errorKind }]) => [name, { ms, p, expected, choice, error: errorKind }]),
  )
  const entry = { at: new Date().toISOString(), kind: answer.kind, claim_id: answer.claim_id, backends, verdict: answer.verdict, decision: answer.decision, choice: answer.choice, ms: answer.ms }
  try {
    await appendLine($, `${home}/${COMPARE_LOG}`, JSON.stringify(entry))
  } catch {
    // A log that cannot be written never costs the caller its verdict.
  }
}
