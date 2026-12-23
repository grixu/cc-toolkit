// Pure helpers for the code story gate: no mods API calls, so the eval and the tool share them.
import type { Answers, DecisionRequest, ProviderName, Question, Questions } from './decision.ts'
import { AGENT_FILE, PROSE_FILE } from './paths.ts'
import { PROVIDER_NAMES, missingKey, type Keys } from './providers/index.ts'
import { COMMITS_CHAR_BUDGET, STATE_CHAR_BUDGET, clip, clipCommits, diffPath, split, type FileDiff } from './risk.ts'

const binary = (instructions: string, yes: string, no: string): Question => ({ type: 'binary', instructions, criteria: { yes, no } })

// Each fact says the change is too small or too plain for a story; all of them must hold in every part of the diff.
export const SKIP_FACTS: Questions = {
  cosmetic_only: binary(
    'Every change in `diff` and `prose` is cosmetic: typos, wording, formatting, whitespace or comments, leaving what the code does unchanged.',
    'Only typos, wording, formatting, whitespace or comments change.',
    'At least one change alters code, configuration, behaviour or the meaning of a document.',
  ),
  docs_only: binary(
    'Every change in `diff` and `prose` is documentation or reference text: READMEs, guides, specs, plans or reports; comment-only edits in code; or reference data in agent instructions (skills, rules, prompts, CLAUDE.md) such as tables, lists, names or paths that does not change what the agent does.',
    'Only documentation, comments or reference text change.',
    'Code, configuration, tests or what an agent does changes too.',
  ),
  tests_only: binary(
    'Every change in `diff` is to tests: test files, fixtures, mocks or test configuration, with production code unchanged.',
    'Only tests and their support files change.',
    'Production code, configuration or documentation changes too.',
  ),
  localized_fix: binary(
    'The change in `diff` is one fix or adjustment confined to one place, such as one function, one condition or a few lines, that a reader understands from the diff alone.',
    'One small, local fix or adjustment.',
    'Several changes, or one that spans functions or files a reader has to connect.',
  ),
  follows_existing_pattern: binary(
    'The change in `diff` repeats a pattern the code already uses, such as one more page, template, endpoint, option or config entry shaped like its neighbours, without new mechanisms.',
    'More of an existing pattern.',
    'A new mechanism, or a change to how an existing one works.',
  ),
  mostly_removal: binary(
    'Most of the change in `diff` deletes code, configuration or a feature, and what it adds is only what the removal needs.',
    'Mostly a removal.',
    'It adds or changes logic beyond what a removal needs.',
  ),
  behaviour_preserving: binary(
    'The `intent` or the diff shows that runtime behaviour and outputs stay the same: a refactor, move, rename, alignment with project conventions, or removal of dead code or unused dependencies.',
    'Behaviour and outputs stay the same.',
    'Something a user, caller or operator observes changes.',
  ),
  independent_small_edits: binary(
    'The change is several small edits with no call or data path between them, each understandable on its own, such as a bundle of unrelated fixes or cleanups.',
    'Unrelated small edits, each readable alone.',
    'One change, or edits that depend on each other.',
  ),
  config_value_change: binary(
    'The change in `diff` only changes values in configuration, CI, build or infrastructure files, such as versions, flags, limits, names or settings, and adds no new resource, service, job or pipeline step.',
    'Only values in existing configuration change.',
    'Code changes, or a resource, service, job or step is added or removed.',
  ),
}

// The opposite fact: one part that shows it is enough for a story, whatever the skip facts say.
export const STORY_FACTS: Questions = {
  new_or_restructured_flow: binary(
    'The change in `diff` adds a module, feature or flow, or changes the order in which several components call each other, so a reader needs the steps across files to understand it. Deleting code, editing reference text or documentation, and fixing one subsystem in place are not a new flow.',
    'It adds a flow or reorders how components work together across files.',
    'No flow is added or reordered: it removes code, edits text, or changes things in place.',
  ),
  agent_procedure_change: binary(
    'The change alters what an agent does during a run, as written in skills, commands, rules, prompts or CLAUDE.md: when it asks, waits or stops, which tools it may use, or which steps it takes. Editing only the reference data an agent reads (tables, lists, names, paths) is not a procedure change.',
    'An agent will act differently in a run.',
    'No agent instruction changes, or only reference data does.',
  ),
  removes_working_mechanism: binary(
    'The change removes or weakens a mechanism that was doing work, such as a cache, guard, retry, check, step or a feature in use, for a reason the `intent`, commits or comments give: a trade-off, a measurement or a cost. Deleting dead or unused code is not this.',
    'A working mechanism goes, for a stated reason.',
    'Nothing in use is removed, or only dead code is.',
  ),
  public_text: binary(
    'The change alters text whose readers are the public or customers: legal terms, a privacy policy, or content a site, course or marketing repository publishes. Judge by the changed files and by `repository`, which is often only a name; a site, course or marketing repository publishes its content.',
    'Legal, privacy or published text for the public or customers changes.',
    'Only internal notes, developer documentation, agent instructions, code or tests change.',
  ),
  delivery_or_operations: binary(
    'The change alters what gets released or published, who may publish it, the policy for automatic dependency updates (such as Renovate or Dependabot configuration), or deployed infrastructure: its resources, provider or version constraints, monitors and alert rules, or the credentials and identities services use.',
    'A release or publishing step or permission, a dependency update policy, or deployed infrastructure, monitors, alerts or service credentials change.',
    'Only application code, tests or docs change, or the tool versions and steps CI uses to build and test, or a dependency is bumped without changing the update policy.',
  ),
  cause_outside_change: binary(
    'The change fixes a defect whose cause lies in code it does not modify, visible only in the unchanged lines around it or explained in the `intent`, so a reader must look past the changed lines to see why the fix works.',
    'The defect sits in code the change leaves as it is.',
    'No defect is fixed, or its cause is in the changed lines.',
  ),
}

export function storyQuestions(): Questions {
  return { ...SKIP_FACTS, ...STORY_FACTS }
}

// The models the questions and THRESHOLDS were measured on. A user-picked model would get cutoffs fitted to another.
export const STORY_MODELS: Record<ProviderName, string> = { typesafe: 'jev-1.16.0', gemini: 'gemini-decision-2' }

// Jev 1.16 reads the shared wording literally: a changeset beside test-only edits made `tests_only` a no, and new test
// cases counted as a new flow. Measured on Jev 1.16 alone.
const JEV_STORY_WORDING: Questions = {
  tests_only: binary(
    'Every change in `diff` and `prose` is to test code: test files, end-to-end page objects, fixtures, mocks, test helpers or test configuration, with production code unchanged.',
    'Only tests and their support files change.',
    'Production code, configuration or documentation changes too, or a new test harness or mechanism appears. A changelog or changeset entry that only describes these tests counts as part of them.',
  ),
  new_or_restructured_flow: binary(
    'The change in `diff` adds a module, feature or flow, or changes the order in which several components call each other, so a reader needs the steps across files to understand it. Changing only existing tests (new cases, updated assertions), deleting code, editing reference text or documentation, and fixing one subsystem in place are not a new flow.',
    'It adds a flow or reorders how components work together across files.',
    'No flow is added or reordered: it changes only existing tests, removes code, edits text, or changes things in place.',
  ),
}

// Gemini 2 answers the shared wording decisively and literally: a removal or an edit at several call sites read as a
// skip even when something used what changed. Measured on Gemini 2 alone.
const GEMINI_STORY_WORDING: Questions = {
  behaviour_preserving: binary(
    'Does everything that runs act the same after this change as before, judging by `diff` and `intent`?',
    'Products, tools, checks and AI agents do what they did, for example a restructure, rename, move or removal of what nothing uses.',
    'Something now acts differently: what a user, caller or operator observes, what a hook, lint rule or CI step catches, or what an AI agent is told to do.',
  ),
  mostly_removal: binary(
    'Judging by `diff` and `intent`, is the change mostly a removal of things that had no consumer?',
    'Most of it deletes code, configuration or a feature that nothing consumed, and what it adds is only what the removal needs.',
    'Whatever consumed the removed part now does without it, or the change mostly adds or changes logic.',
  ),
  cause_outside_change: binary(
    'Does the change fix a defect whose cause lies in code it leaves as it is?',
    'The cause shows only in the unchanged lines around the fix or in `intent`, so a reader must look past the changed lines to see why the fix works.',
    'The cause is in the changed lines, or the change fixes no defect.',
  ),
  localized_fix: binary(
    'Is the change in `diff` one small fix or adjustment in one place?',
    'One function, one condition or a few lines change, and a reader understands it from the diff alone.',
    'There are several changes, or one that spans functions or files a reader has to connect.',
  ),
  tests_only: binary(
    'Is every change in `diff` and `prose` to tests or their support files?',
    'Only test files, fixtures, mocks, test configuration, eval cases or graders change.',
    'Production code, configuration or documentation for people changes too.',
  ),
  follows_existing_pattern: binary(
    'Does the change in `diff` repeat a pattern the code already uses, without new mechanisms?',
    'More of an existing pattern, for example one more page, template, endpoint, option or config entry shaped like its neighbours. The same edit repeated at several call sites counts when each site gets the same existing call and what callers observe stays the same.',
    'A new mechanism, or a change to how an existing one works.',
  ),
}

export function storyRequest(input: Record<string, unknown>): DecisionRequest {
  const variants = { typesafe: { questions: JEV_STORY_WORDING }, gemini: { questions: GEMINI_STORY_WORDING } }
  return { input, questions: storyQuestions(), variants }
}

export const DIFFSTAT_CHAR_BUDGET = 4_000
export const REPOSITORY_CHAR_BUDGET = 1_000

export type RepositoryFacts = { name: string; description?: string; topics?: string[]; readme?: string }

// What the repository is for decides whether a small change reaches people outside it (legal text, publishing,
// dependency policy). GitHub's description is short and deliberate; the README opening stands in when it is missing.
export function repositoryContext(repo: RepositoryFacts): string {
  const about = repo.description?.trim() || readmeOpening(repo.readme ?? '')
  const topics = repo.topics?.length ? `Topics: ${repo.topics.join(', ')}` : ''
  return clip([repo.name, about, topics].filter(Boolean).join('\n'), REPOSITORY_CHAR_BUDGET)
}

function readmeOpening(readme: string): string {
  const prose = readme
    .split('\n')
    .filter((line) => !/^\s*(<|!\[|\[!\[|```)/.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return prose.slice(0, REPOSITORY_CHAR_BUDGET)
}
// A diff past this many requests is far too large to skip a story for, so it is never sent at all.
export const MAX_STORY_PARTS = 4

export type StoryPlan = { tooLarge: true } | { tooLarge: false; states: ReturnType<typeof storyState>[] }

export const STORY_DIFF_BUDGET = STATE_CHAR_BUDGET - DIFFSTAT_CHAR_BUDGET
export const DESCRIPTION_CHAR_BUDGET = 6_000
export const INTENT_CHAR_BUDGET = DESCRIPTION_CHAR_BUDGET + COMMITS_CHAR_BUDGET + 500

export type Intent = { title: string; description: string; commits: string }

// Sections pr-open generates from its own results would hand the gate its answer, so they never reach it, at whatever
// heading level an author has moved them to.
const GENERATED_HEADING = /^(#{1,6}) (Code story|Proof|Risk)\b/
const HEADING = /^(#{1,6}) /
const LINK_DEFINITION = /^\[[^\]]+\]: /

export function storyIntent(title: string, body: string, commits: string): Intent {
  return {
    title,
    description: clip(withoutGeneratedSections(body).trim(), DESCRIPTION_CHAR_BUDGET),
    commits: clipCommits(commits.trim()),
  }
}

// A generated section runs to the next heading at its level or above, or to the link definitions that close the body.
function withoutGeneratedSections(body: string): string {
  const kept: string[] = []
  let skippedLevel = 0
  for (const line of body.split('\n')) {
    const level = line.match(HEADING)?.[1].length ?? 0
    const sectionEnds = (level > 0 && level <= skippedLevel) || LINK_DEFINITION.test(line)
    if (skippedLevel && sectionEnds) skippedLevel = 0

    const generated = line.match(GENERATED_HEADING)
    if (generated) skippedLevel = generated[1].length
    else if (!skippedLevel) kept.push(line)
  }
  return kept.join('\n')
}

export function storyDiffBudget(intent?: Intent, repository?: string): number {
  return STORY_DIFF_BUDGET - (intent ? INTENT_CHAR_BUDGET : 0) - (repository ? REPOSITORY_CHAR_BUDGET : 0)
}

export function planStory(files: FileDiff[], diffstat: string, intent?: Intent, repository?: string): StoryPlan {
  const stat = clip(diffstat.trimEnd(), DIFFSTAT_CHAR_BUDGET)
  const plan = split(files, storyDiffBudget(intent, repository), MAX_STORY_PARTS)
  if (plan.skippedFiles.length) return { tooLarge: true }
  const parts = plan.parts.length ? plan.parts : [{ files: [], diff: '(no reviewable text diff: only lockfiles, binary or generated files changed)' }]
  return { tooLarge: false, states: parts.map((p) => storyState(p, stat, intent, repository)) }
}

// The diffstat and intent travel in every part so a model judging one part still sees the whole change.
export function storyState(part: { files: string[]; diff: string }, diffstat: string, intent?: Intent, repository?: string) {
  const code: string[] = []
  const prose: string[] = []
  for (const text of part.diff.split(/\n(?=diff --git a\/)/)) {
    const path = diffPath(text) ?? ''
    ;(PROSE_FILE.test(path) && !AGENT_FILE.test(path) ? prose : code).push(text)
  }
  return {
    ...(repository ? { repository } : {}),
    ...(intent ? { intent } : {}),
    diffstat,
    files: part.files,
    diff: code.join('\n'),
    ...(prose.length ? { prose: prose.join('\n') } : {}),
  }
}

export type Facts = Record<string, number>
export type Thresholds = { skipAt: number; storyAt: number }

const pYes = (answers: Answers, key: string) => {
  const a = answers[key]
  return a?.type === 'binary' ? a.p : undefined
}

export function missingFact(answers: Answers): string | undefined {
  return Object.keys(storyQuestions()).find((key) => pYes(answers, key) === undefined)
}

// A skip fact holds for the change only as far as it holds in its weakest part; a story fact in its strongest.
export function aggregateFacts(parts: Answers[]): Facts {
  const values = (key: string) => parts.map((a) => pYes(a, key) ?? 0)
  return {
    ...Object.fromEntries(Object.keys(SKIP_FACTS).map((key) => [key, Math.min(...values(key))])),
    ...Object.fromEntries(Object.keys(STORY_FACTS).map((key) => [key, Math.max(...values(key))])),
  }
}

export function decide(facts: Facts, t: Thresholds): { story: boolean; reason: string } {
  const flow = Object.keys(STORY_FACTS).find((key) => (facts[key] ?? 0) >= t.storyAt)
  if (flow) return { story: true, reason: flow }
  const skip = Object.keys(SKIP_FACTS).find((key) => (facts[key] ?? 0) >= t.skipAt)
  return skip ? { story: false, reason: skip } : { story: true, reason: 'no skip fact held' }
}

// Fitted on 158 owner-labelled PRs so that none labelled `story` is skipped, each on its model in STORY_MODELS. Gemini's
// skipAt was raised until it sits at least 0.05 above the strongest skip fact of any story PR no story fact holds; Jev's pair takes the
// strictest values of its three runs' fits. On 62 PRs kept out of the fit Gemini
// skipped 16 of 32 labelled `skip` and 2 of 30 labelled `story`; Jev 11 or 12 and 2.
export const THRESHOLDS: Record<ProviderName, Thresholds> = {
  typesafe: { skipAt: 0.7, storyAt: 0.9 },
  gemini: { skipAt: 0.875, storyAt: 0.85 },
}

export const GATE_MODES = ['auto', ...PROVIDER_NAMES] as const

// Gemini first: on 62 later PRs it skipped 16 labelled `skip` and Jev 11 or 12, each skipping the same 2 story PRs.
const AUTO_ORDER: ProviderName[] = ['gemini', 'typesafe']

// One backend decides. Under auto, the other one with a key is asked only when the first fails; pr-open calls the gate
// mid-run, so it never asks which backend to use.
export function chooseGateBackends(options, keys: Keys): ProviderName[] {
  const configured = typeof options?.story_gate_backend === 'string' ? options.story_gate_backend.trim() : ''
  const mode = (GATE_MODES as readonly string[]).includes(configured) ? configured : 'auto'
  if (mode !== 'auto') {
    if (!keys[mode]) throw new Error(missingKey(mode as ProviderName, 'dev-kit'))
    return [mode as ProviderName]
  }
  const names = AUTO_ORDER.filter((name) => keys[name])
  if (!names.length) throw new Error(PROVIDER_NAMES.map((name) => missingKey(name, 'dev-kit')).join('; or '))
  return names
}
