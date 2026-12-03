// What each changed source file is, so a review can stop sending a lens the files its rules cannot fire on. A decision
// model (Jev, Gemini Decision) answers the questions below for one file; typesOf turns the answers into change types.
// Paths already settle tests, IaC, pipelines, docs and config data, so only `source` files come here.
import type { Answers, DecisionRequest, Questions } from './decision.ts'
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
  if (wholeDiff(file.diff)) return { input: changeTypesInput(file), questions: CHANGE_QUESTIONS }
  const { presentation_only: _p, raw_html_output: _r, ...questions } = CHANGE_QUESTIONS
  return { input: changeTypesInput(file), questions }
}

export function headOf(text: string): string {
  return text.split('\n').slice(0, HEAD_LINES).join('\n')
}

// The least p that counts as yes; 1 - it is the most that counts as a confident no. Both backends made no wrong
// exclusion anywhere from 0.6 to 0.95 on the 30 eval cases, so 0.8 keeps a margin at a cost of one missed narrowing.
export const CONFIDENT: Record<'typesafe' | 'gemini', number> = {
  typesafe: 0.8,
  gemini: 0.8,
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
