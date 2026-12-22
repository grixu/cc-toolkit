import { limiter, type ProviderName } from './decision.ts'
import { CONCURRENCY, KINDS, judge, parseCall } from './panel.ts'
import { PROVIDER_NAMES } from './providers/index.ts'

const TOOL = 'research_judge'
const DESCRIPTION =
  "Ask a decision panel, TypeSafe Jev and Gemini Decision side by side, one question about one claim or item. Send one claim per call, never several. `input` is the text to judge, such as a claim with its source span and surroundings; it reaches the models under the key `input`. Returns JSON: each backend's answer (`p`, `expected` with `p` scaled to 0-1, or `choice`) and its time, a `verdict` (agree, disagree, band: an answer too close to the middle, single: one backend answered, none: no backend answered) and a `decision` (accepted, rejected, choice or undecided). On undecided or verdict none, judge the claim some other way. A size choice that splits picks the larger size, so list `options` smallest first."
const QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['binary', 'scale', 'choice'] },
    text: { type: 'string', description: 'The question, about this one claim only' },
    criteria: { type: 'string', description: 'Optional. When the answer is yes, when it is no, stated literally; the models read it word for word' },
    options: {
      description: 'Scale: the level descriptions as an array, lowest first. Choice: an object of option key to description, smallest first. Not used for binary.',
      anyOf: [
        { type: 'array', items: { type: 'string' } },
        { type: 'object', additionalProperties: { type: 'string' } },
      ],
    },
  },
  required: ['type', 'text'],
}

export function register(on, options) {
  const limits = Object.fromEntries(PROVIDER_NAMES.map((name) => [name, limiter(CONCURRENCY)])) as Record<ProviderName, ReturnType<typeof limiter>>

  on('session.start', async ($, e, next) => {
    // The tool exists with no key too: it answers verdict none, which sends the workflow to its refuters.
    try {
      await $.tool.register({
        name: TOOL,
        description: DESCRIPTION,
        inputSchema: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: [...KINDS], description: 'What is being judged' },
            input: { type: 'string', description: 'The text to judge: one claim with its source span' },
            question: QUESTION_SCHEMA,
            claim_id: { type: 'string', description: 'Optional. The claim id, echoed in the result and the compare log' },
          },
          required: ['kind', 'input', 'question'],
        },
      })
    } catch {
      // A refused registration leaves the session without the tool, and the workflow falls back to its refuters.
    }
    return next(e)
  })

  on('tool.call', { tool: `mcp__deep-research__${TOOL}` }, async ($, e) => {
    try {
      return { result: JSON.stringify(await judge($, parseCall(e), options, limits), null, 2) }
    } catch (error) {
      return unavailable(error instanceof Error ? error.message : String(error))
    }
  }).catch(($, e, next) => unavailable(`the hook failed (${next.error.kind}): ${next.error.message}`))
}

function unavailable(reason: string) {
  return { result: JSON.stringify({ verdict: 'none', decision: 'undecided', error: reason }) }
}
