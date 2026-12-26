import type { Answers, DecisionRequest, ProviderName, Question, Questions } from './decision.ts'
import { AGENT_FILE, PROSE_FILE, fileDiffs, type Part } from './jev.ts'

export type Cutoffs = { suggestAt: number; rejectAt: number; suppressAt: number }

// The models the cutoffs were measured on. A user-picked model would get cutoffs fitted to another.
export const PROOF_MODELS: Record<ProviderName, string> = { typesafe: 'jev-1.16.0', gemini: 'gemini-decision-2' }

// Picked on 36 owner-labelled dev pull requests by a rule fixed before tuning: at most 20% of kinds left to the user,
// then the fewest needed proofs missed, then the fewest unneeded ones suggested. Suppression sits 0.05 above the
// strongest no_behavior_change of any pull request that needed proof, and never below 0.7. They assume one docs-only
// pull request labelled screenshots needs no proof; with that label the rule turns suppression off. Gemini's cutoffs
// also keep rejectAt at least 0.05 under the nearest needed proof, a condition added after the first results:
// gemini-decision-2 answers sharply, and without it the cutoff sat 0.01 under one and missed it out of sample.
export const CUTOFFS: Record<ProviderName, Cutoffs> = {
  typesafe: { suggestAt: 0.38, rejectAt: 0.02, suppressAt: 0.7 },
  gemini: { suggestAt: 0.21, rejectAt: 0.02, suppressAt: 0.72 },
}

export const PROOF_MODES = ['auto', 'typesafe', 'gemini'] as const

// Best first under auto: on the fresh set Gemini missed 0 needed kinds with 20 unneeded suggested, Jev 2 and 22-23.
// Jev answers only when Gemini has no key or fails.
export const AUTO_ORDER: ProviderName[] = ['gemini', 'typesafe']

export const FACTS = {
  appearance_changed: '`diff` changes how a screen looks to a user, such as layout, styling or visible text.',
  ui_flow_changed:
    '`diff` changes what a user does across steps in the UI, or how the UI responds to a click, typing or other input. A change to layout, styling or text alone is not this.',
  endpoint_response_changed:
    '`diff` changes what an HTTP or RPC endpoint returns to its caller: its status, body, fields, error codes or headers, or which callers it allows.',
  command_output_changed:
    '`diff` changes what a command, script, migration, job, build or test run prints, logs or does when started from a terminal, including through the configuration or environment it reads. Code that only serves HTTP requests or renders a UI is not this.',
  no_behavior_change:
    'The change in `diff` leaves what the program does unchanged, as with documentation, comments, agent instructions, version bumps, removal of unreachable code or refactors that keep behaviour.',
}

export const KIND_OF_FACT = {
  appearance_changed: 'screenshots',
  ui_flow_changed: 'video',
  endpoint_response_changed: 'api',
  command_output_changed: 'terminal',
} as const

export type Signal = 'suggest' | 'reject' | 'uncertain'
export type ScoredSignal = { signal: Signal; p: number }
export type Kind = (typeof KIND_OF_FACT)[keyof typeof KIND_OF_FACT]
const binary = (instructions: string, yes: string, no: string): Question => ({ type: 'binary', instructions, criteria: { yes, no } })

// Jev 1.16's own wording of three facts; terminal and no_behavior_change ranked better as the shared questions ask them.
const JEV_PROOF_WORDING: Questions = {
  appearance_changed: binary(
    'Does `diff` change what a person sees on a screen of the app, such as layout, styling, colours or visible text?',
    'Edits to components, templates, pages or stylesheets that render in the app, so a screenshot taken before and after the change would differ.',
    'Backend code, API schemas and generated client types, webhook or message handlers, Slack or email templates, CI, infrastructure and docs; also UI logic that changes behaviour while the rendered look stays the same.',
  ),
  ui_flow_changed: binary(
    "Does `diff` change how a user moves through the app's screens, or what the UI does in response to clicks, typing or navigation?",
    'Changed routes, forms, modals, event handlers, conditions that show or hide UI, or permission checks that change what a user can open or do on a screen.',
    'A change to look or text alone; backend endpoints, flags or DTOs with their consuming screens outside `diff`; agent skills or instructions that describe UI work; CI, infrastructure and docs.',
  ),
  endpoint_response_changed: binary(
    'Does `diff` change what an HTTP or RPC endpoint of this project returns to its caller: status, body fields, error codes, headers or who may call it?',
    "Edits to controllers, route handlers, webhook receivers, response DTOs or access guards that a request to the server running on a developer's machine would reveal.",
    'Calls this project makes to other services; API docs or generated types alone; infrastructure and CI.',
  ),
}

// gemini-decision-2's own wording of three facts. It reads the shared endpoint question literally, so api proof for
// outbound calls and background workers scored near 0; the screen question also counts pages the backend serves.
const GEMINI_PROOF_WORDING: Questions = {
  appearance_changed: binary(
    FACTS.appearance_changed,
    'A screen looks different to a user. A page this project serves to a browser counts even when backend code or a library renders it, such as an API docs UI like Swagger, a server-rendered page or an admin page, including when that page is now shown or refused (401, 403 or a login wall) to some users.',
    'No screen or page a browser shows looks different. A JSON API response is not a screen.',
  ),
  ui_flow_changed: binary(
    "Does `diff` change what happens while a user works in this project's UI?",
    'What they can choose, submit or open changes, or how the screen responds: a new or removed option, form, step, dialog or page; or behaviour while scrolling, hovering or animating. Server code counts when it changes which options, steps or pages the UI offers.',
    'Only a static look or wording that one screenshot shows in full changes; or someone using the UI would notice no difference, as with tests, documentation, infrastructure or background processing.',
  ),
  endpoint_response_changed: binary(
    "Does `diff` change backend behaviour, in code that runs inside this project's server, workers or jobs: what its own endpoints do, the calls it makes to external APIs, or what its workers and background jobs do?",
    'An endpoint of this project returns a different status, body, fields, error codes or headers, or allows different callers; or the backend starts, stops or changes a call to an external API; or a background worker or job does something different, including what it does or reports when processing an item fails.',
    'The backend behaves as before; request-serving code changes only log wording, metrics, tracing or comments; or `diff` changes only tests, generated client types, API docs, frontend code or CI workflows.',
  ),
}

export function proofRequest(part: Part, context: { diffstat: string }): DecisionRequest {
  return {
    input: partState(part, context),
    questions: factQuestions(),
    variants: {
      typesafe: { questions: JEV_PROOF_WORDING },
      gemini: { questions: GEMINI_PROOF_WORDING, omitInput: ['commits'] },
    },
  }
}

export function factQuestions(): Questions {
  return Object.fromEntries(Object.entries(FACTS).map(([key, instructions]) => [key, { type: 'binary', instructions }]))
}

const pYes = (answers: Answers, key: string) => {
  const answer = answers[key]
  return answer?.type === 'binary' ? answer.p : undefined
}

export function signalOf(p: number, cutoffs: Cutoffs): Signal {
  if (p >= cutoffs.suggestAt) return 'suggest'
  if (p <= cutoffs.rejectAt) return 'reject'
  return 'uncertain'
}

export function missingFact(answers: Answers): string | undefined {
  return Object.keys(FACTS).find((key) => pYes(answers, key) === undefined)
}

// Prose sits apart from `diff`, since a doc describing a change reads to Jev as code making it; agent instructions
// stay in `diff` because they direct an agent. `commits` goes empty because commit messages argue for the change and
// pulled Jev's answers away from the labels; the field stays because the measured state kept it.
export function partState(part: Part, context: { diffstat: string }) {
  const code: string[] = []
  const prose: string[] = []
  for (const { path, text } of fileDiffs(part.diff)) {
    ;(PROSE_FILE.test(path) && !AGENT_FILE.test(path) ? prose : code).push(text)
  }
  return {
    commits: '',
    diffstat: context.diffstat,
    files: part.files,
    diff: code.join('\n'),
    ...(prose.length ? { prose: prose.join('\n') } : {}),
  }
}

// A kind counts when any part shows it, while one docs-only part must not suppress the proof another part needs.
export function aggregate(parts: Answers[], cutoffs: Cutoffs): { signals: Record<Kind, ScoredSignal>; noBehaviorChange: ScoredSignal; suppressed: boolean } {
  const sig = (p: number): ScoredSignal => ({ signal: signalOf(p, cutoffs), p })
  const values = (key: string) => parts.map((a) => pYes(a, key)!)
  const signals = Object.fromEntries(
    Object.entries(KIND_OF_FACT).map(([fact, kind]) => [kind, sig(Math.max(...values(fact)))]),
  ) as Record<Kind, ScoredSignal>
  const noChange = Math.min(...values('no_behavior_change'))
  const suppressed = noChange >= cutoffs.suppressAt
  const noBehaviorChange: ScoredSignal = { signal: suppressed ? 'suggest' : noChange <= cutoffs.rejectAt ? 'reject' : 'uncertain', p: noChange }
  return { signals, noBehaviorChange, suppressed }
}
