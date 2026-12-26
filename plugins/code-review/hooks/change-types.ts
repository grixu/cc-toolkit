// What each changed source file is, so a review can stop sending a lens the files its rules cannot fire on. A decision
// model (Jev, Gemini Decision) answers the questions below for one file; typesOf turns the answers into change types.
// Paths already settle tests, IaC, pipelines, docs and config data, so only `source` files come here.
import type { Answers, DecisionRequest, PromptVariant, ProviderName, Questions } from './decision.ts'
import { cut, listWithin } from './apply-decision.ts'

export const CHANGE_TYPES = ['frontend', 'backend', 'database', 'tooling', 'migration', 'presentation-only'] as const
export type ChangeType = (typeof CHANGE_TYPES)[number]

export const FIELD_BUDGET = { diff: 8000, head: 4000, changed_files: 3000 } as const

export const HEAD_LINES = 60

export const CHANGE_QUESTIONS: Questions = {
  frontend: {
    type: 'binary',
    instructions: 'Does the file at `path` run in a browser or render a user interface?',
    criteria: {
      yes: 'A UI component, page, layout, client-side store or composable, or browser-only code.',
      no: 'It runs only on a server, in a build, in a terminal, or is shared logic with no UI.',
    },
  },
  backend: {
    type: 'binary',
    instructions: 'Does the file at `path` run on a server that handles requests, jobs, queues or messages in production?',
    criteria: {
      yes: 'An HTTP or RPC handler, server route, service, worker, job, queue consumer or server middleware.',
      no: 'It runs in a browser, in a build, in a terminal by a developer, or is shared logic with no server role.',
    },
  },
  database: {
    type: 'binary',
    instructions: 'Does the file at `path` define a database schema, a migration, an ORM model or the queries the program runs?',
  },
  tooling: {
    type: 'binary',
    instructions:
      'Is the file at `path` used only by developers or CI to build, bundle, lint, format, test, generate code or run one-off maintenance, and never by the running product?',
    criteria: {
      yes: 'A bundler, linter, formatter or test-runner config module, a build or release script, a code generator, a developer CLI.',
      no: 'The running product imports or executes it: application code, a server entry point, a production job or CLI the product ships.',
    },
  },
  migration: {
    type: 'binary',
    instructions: 'Is the file at `path` a database migration: a script that changes a schema or moves data once, run in order with others?',
  },
  presentation_only: {
    type: 'binary',
    instructions:
      'Does `diff` change only markup, styling, layout classes or visible text, leaving every script, binding, condition, handler and data flow as it was?',
    criteria: {
      yes: 'Only template or JSX structure, CSS, class names, copy or translations changed.',
      no: 'Any logic changed: a script block, a computed value, a condition, an event handler, a prop, a fetch, a binding expression.',
    },
  },
  raw_html_output: {
    type: 'binary',
    instructions:
      'Does `diff` add or change a place that renders a string as raw HTML, such as v-html, dangerouslySetInnerHTML, innerHTML or an unescaped template tag?',
  },
}

const binary = (instructions: string, yes: string, no: string) => ({ type: 'binary' as const, instructions, criteria: { yes, no } })

// Each backend's own wording of tooling and presentation_only, picked on the change-types eval with the model pinned
// in CHANGE_MODELS: the shared wording let both models read a framework config the app loads at startup as tooling.
// Evals replace an entry to replay a reworded arm through classifyChange.
export const CHANGE_VARIANTS: Partial<Record<ProviderName, PromptVariant>> = {
  gemini: {
    questions: {
      tooling: binary(
        'Is the file at `path` used only by developers or CI to build, bundle, lint, format, test, generate code or run one-off maintenance, and is the file itself never loaded, read, sent, rendered or executed by the running product?',
        'It belongs to the build or the checks themselves and nothing in the running product loads it: a bundler, styling-tool, linter, formatter or test-runner config module, a build or release script, a code generator, a developer CLI, the configuration file of a documentation or static-site generator, configuration read only by a build or deploy tool, or a bundler\'s development-server settings.',
        'The running product imports, executes or loads it: application code, a server entry point, a production job or CLI the product ships. A page, component, template (email templates included), or a client or server script that the product itself runs, is the product, even when a build step compiles or bundles it. So is framework configuration that the deployed application process itself reads at startup to set its runtime settings, rendering or request handling, even when the same file also holds build settings.',
      ),
      presentation_only: binary(
        'Does `diff` change only the markup, styling, layout classes, theme values or visible text of a user-interface file, an email template or a stylesheet, or only its whitespace, leaving the code of every script, binding, condition and handler unchanged apart from whitespace?',
        'Only template or JSX structure, CSS, class names, style theme or design-token values, copy or translations changed. A change only to indentation, line breaks or blank lines in such a file is yes, inside a script block too, as long as no string\'s content changes. A component, page or email template that also holds a script is still yes when the changed lines are only these.',
        'Any code other than markup, class names, styles, theme values or copy was edited beyond whitespace: a line of a script, a computed value, condition, event handler, prop, fetch or binding expression was added, removed or rewritten, even if it seems to do the same thing. Or the file holds no markup, styles or translations of its own, such as a controller, service, route handler, middleware, worker or job, even when only a string, log message, comment, indentation or blank line differs.',
      ),
    },
  },
  typesafe: {
    questions: {
      tooling: binary(
        'Is the file at `path` read or run only to develop, build, test, release or do one-off maintenance on the product?',
        'A build, release, code generation or maintenance script, a seed script for local or test data, a build helper or developer CLI, or settings read only by a bundler, linter, formatter, test runner, CSS build, documentation build, static-site build or deploy step.',
        'The running product uses it: application code, a server entry point, a scheduled job, a CLI the product ships, or configuration the running app loads when it starts or serves requests, even if the same file also sets build options.',
      ),
      presentation_only: binary(
        'Is every change in `diff` to the markup, styles, displayed copy or translations of a UI component, page, email template, stylesheet or theme configuration?',
        'Only template or JSX structure, CSS, class names, theme values, or copy and translations shown on a screen or in an email changed.',
        'A script block, computed value, condition, event handler, fetch, binding expression, or a prop other than class or style changed; or the file is a server module such as a controller, service or job, even if only its strings, log messages or comments changed.',
      ),
    },
  },
}

// CONFIDENT and the wording above hold only for these models; evals replace an entry to replay another model.
export const CHANGE_MODELS: Record<'typesafe' | 'gemini', string> = {
  typesafe: 'jev-1.16.0',
  gemini: 'gemini-decision-2',
}

// Under `auto`, best first: on dev Jev removed 68 lens-file pairs rightly and 12.67 wrongly, Gemini 72 and 62.
export const CHANGE_AUTO_ORDER: readonly ProviderName[] = ['typesafe', 'gemini']

export type FileInput = { path: string; diff?: string | null; head?: string | null; changedFiles?: string[] | null }

export function changeTypesInput(file: FileInput): Record<string, unknown> {
  const input: Record<string, unknown> = { path: file.path }
  if (file.diff?.trim()) input.diff = cut(file.diff.trim(), FIELD_BUDGET.diff)
  if (file.head?.trim()) input.head = cut(file.head.trim(), FIELD_BUDGET.head)
  if (file.changedFiles?.length) input.changed_files = listWithin(file.changedFiles, FIELD_BUDGET.changed_files)
  return input
}

// presentation_only and raw_html_output judge the whole diff, so they are asked only when the model sees all of it: a
// review of named paths and an untracked file have no diff, and a cut one hides its later hunks.
export function wholeDiff(diff: string | null | undefined): boolean {
  const d = diff?.trim() ?? ''
  return d.length > 0 && d.length <= FIELD_BUDGET.diff
}

export function changeTypesRequest(file: FileInput): DecisionRequest {
  if (wholeDiff(file.diff)) return { input: changeTypesInput(file), questions: CHANGE_QUESTIONS, variants: CHANGE_VARIANTS }
  const { presentation_only: _p, raw_html_output: _r, ...questions } = CHANGE_QUESTIONS
  return { input: changeTypesInput(file), questions, variants: CHANGE_VARIANTS }
}

export function headOf(text: string): string {
  return text.split('\n').slice(0, HEAD_LINES).join('\n')
}

// The least p that counts as yes; 1 - it is the most that counts as a confident no. Picked per backend as the lowest
// threshold with no wrong exclusion and a margin of at least 0.05 on the eval's synthetic cases and replayed reviews;
// both models keep about 0.4 to the nearest file that must stay with its lenses.
export const CONFIDENT: Record<'typesafe' | 'gemini', number> = {
  typesafe: 0.6,
  gemini: 0.6,
}

// A narrowing type needs its own yes and a confident no on everything that would make the file matter to the lens it
// leaves: a build script that also serves requests, or a migration run against production data, is not tooling, and a
// template change that adds v-html is not presentation-only. A missing answer counts as neither, so the file stays
// with every lens.
export function typesOf(answers: Answers, confident: number): ChangeType[] {
  const p = (key: string) => {
    const a = answers[key]
    return a?.type === 'binary' ? a.p : undefined
  }
  const yes = (key: string) => (p(key) ?? 0) >= confident
  const no = (key: string) => {
    const v = p(key)
    return v !== undefined && v <= 1 - confident
  }
  const types: ChangeType[] = []
  if (yes('frontend')) types.push('frontend')
  if (yes('backend')) types.push('backend')
  if (yes('database')) types.push('database')
  if (yes('tooling') && no('frontend') && no('backend') && no('migration')) types.push('tooling')
  if (yes('migration') && no('frontend')) types.push('migration')
  if (yes('presentation_only') && no('raw_html_output')) types.push('presentation-only')
  return types
}
