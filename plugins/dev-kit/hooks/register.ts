import { DecisionError, ask, limiter, type DecisionProvider, type DecisionRequest, type Limit, type Questions } from './decision.ts'
import { MODES, appendLine, chooseBackends, choiceNeeded, createProvider, hasAnyKey, label, providerKeys, type ProviderName } from './providers/index.ts'
import { EVIDENCE_BUDGET, atomicQuestions, evidenceForFiles, experimentalAnswers, stripTrailingRisk, validateEvidence, type ExecutionEvidence } from './evidence.ts'
import { FACTOR_REPEATS, GEMINI_RISK_MODEL, JEV_RISK_MODEL, averageAnswers, factorGroup, factorReport, factorRequests, scoreFactors, testsInChange, type FactorGroup } from './factors.ts'
import {
  MAX_STORY_PARTS,
  STORY_MODELS,
  THRESHOLDS,
  aggregateFacts,
  chooseGateBackends,
  decide,
  missingFact,
  planStory,
  repositoryContext,
  storyDiffBudget,
  storyIntent,
  storyRequest,
} from './story.ts'

import {
  MAX_PARTS,
  SLICING_SYSTEM,
  STATE_CHAR_BUDGET,
  aggregate,
  assignSlices,
  clipBulk,
  clipCommits,
  fileStatuses,
  groupsOf,
  halve,
  intentQuestions,
  intentState,
  isDependencyManifest,
  isExcluded,
  isSafeRef,
  labelFor,
  majorBumps,
  missingAnswer,
  missingIntent,
  parseSlices,
  partState,
  policyQuestions,
  policyState,
  pool,
  questions,
  readConfig,
  slicingPrompt,
  split,
  splitSlices,
  testPaths,
  testsNeeded,
  trimmedOption,
  untestedGroups,
  type FileDiff,
  type FileStatus,
  type IntentResult,
  type PartResult,
  type Slice,
} from './risk.ts'

const TOOL = 'pr_risk'
const LOW_CONFIDENCE = 0.5
const NOT_ASSESSED_SAMPLE = 20
const SLICING_MODEL = 'haiku'
const CONCURRENCY = 4
// Each split halves the request, so three levels cover a part at eight times the token limit.
const MAX_SPLIT_DEPTH = 3
const COMPARE_LOG = '.cache/dev-kit/compare.jsonl'
const STORY_TOOL = 'story_signals'
const STORY_LOG = '.cache/dev-kit/story-gate.jsonl'
const STORY_DESCRIPTION =
  'Decide whether a branch is worth a code story, with a decision model: TypeSafe Jev, Gemini Decision, or both. Sends the diff of <base>...HEAD with its diffstat, the commits, and the pull request title and description you pass, asks fact questions about how large the change is and what it touches, and returns JSON: `story` (true or false), `reason` (the fact that decided, `too large`, or `no skip fact held`), `backend` and `models` (who answered), `failed` (a backend that did not), and each fact\'s probability. Call it once the pull request description is drafted.'
const DESCRIPTION =
  'Assess the risk a branch introduces, with a decision model: TypeSafe Jev, Gemini Decision, or both side by side. Groups the changed files of <base>...HEAD into vertical slices, sends each slice\'s diff to the model and, separately, the change\'s purpose with each slice\'s file statistics, and returns JSON: for the change and for each slice, the risk level with the impact of a mistake, its complexity and likelihood, the manual evidence it needs and whether the description carries it, any rule that adjusted them, what the change does (adds, changes, fixes, restructures), the types of change, and risk flags; plus confidence, the GitHub label to apply, how much of the diff was assessed, and the backend and model that answered. With both backends, `comparison` holds each backend\'s levels. Call it when preparing or reviewing a pull request.'

export function register(on, options) {
  const config = readConfig(options)

  on('session.start', async ($, e, next) => {
    // Without a key nothing may leave the machine, so the tool does not exist at all.
    if (hasAnyKey(await providerKeys($, options))) {
      try {
        await $.tool.register({
          name: TOOL,
          description: DESCRIPTION,
          inputSchema: {
            type: 'object',
            properties: {
              base: { type: 'string', description: 'The branch the change merges into, such as main' },
              repo: {
                type: 'string',
                description:
                  "Optional. The absolute path of the working tree the branch is checked out in, such as a git worktree outside the session's directory. Without it the tool reads the session's working directory, then the directory the session started in.",
              },
              context: {
                type: 'string',
                description:
                  "Optional. What the change is for: the pull request's title and description, and the linked ticket's title and description when known. Used only to judge whether each slice adds, changes, fixes or restructures behaviour.",
              },
              testing_policy: {
                type: 'string',
                description:
                  "Optional. The repository's rules on what gets tested and how, in a few sentences, from its CLAUDE.md, AGENTS.md, CONTRIBUTING or CI: which code needs unit or integration tests, what is left to e2e, and what is never tested. Used only to decide whether a slice that changes logic without a test breaks those rules.",
              },
              execution_context: {
                type: 'array',
                maxItems: 8,
                description: 'Optional committed source excerpts relevant to changed files; refs must be full base or HEAD commit IDs.',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['path', 'sources'],
                  properties: {
                    path: { type: 'string' },
                    sources: {
                      type: 'array',
                      minItems: 1,
                      maxItems: 4,
                      items: {
                        type: 'object',
                        additionalProperties: false,
                        required: ['path', 'ref', 'facts'],
                        properties: {
                          path: { type: 'string' },
                          ref: { type: 'string' },
                          symbol: { type: 'string' },
                          facts: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string' } },
                        },
                      },
                    },
                  },
                },
              },
              backend: {
                type: 'string',
                enum: [...MODES],
                description: 'Optional. The decision backend the user chose: typesafe, gemini or both. Pass it only with the user\'s answer after a "Backend choice needed" result.',
              },
              risk_policy: { type: 'string', enum: ['calibrated-v1', 'evidence-v1'], description: 'Optional risk policy; evidence-v1 is stricter and unvalidated.' },
              risk_experiment: { type: 'string', enum: ['atomic-v1'], description: 'Optional experimental signals; does not change risk policy.' },
              slices: {
                type: 'array',
                description:
                  'Optional. The change grouped into vertical slices: each one feature, fix or concern with its code, tests, configuration and docs together, and every changed file, as git diff prints its path, in exactly one slice. Omit it and the tool groups the files itself.',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string', description: 'What the slice changes, in a few neutral words' },
                    files: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['title', 'files'],
                },
              },
            },
            required: ['base'],
          },
        })
      } catch {
        // A refused registration leaves the session without the tool, which pr-open treats as unconfigured.
      }
      try {
        await $.tool.register({
          name: STORY_TOOL,
          description: STORY_DESCRIPTION,
          inputSchema: {
            type: 'object',
            properties: {
              base: { type: 'string', description: 'The branch the change merges into, such as main' },
              repo: {
                type: 'string',
                description: "Optional. The absolute path of the working tree the branch is checked out in. Without it the tool reads the session's working directory, then the directory the session started in.",
              },
              title: { type: 'string', description: "The pull request's title, drafted or current" },
              description: { type: 'string', description: "The pull request's body, drafted or current. Generated Code story, Proof and Risk sections are dropped before it is sent." },
            },
            required: ['base'],
          },
        })
      } catch {
        // Without the tool pr-open generates the story, as it does without a key.
      }
    }
    return next(e)
  })

  on('tool.call', { tool: 'mcp__dev-kit__story_signals' }, async ($, e) => {
    try {
      return { result: JSON.stringify(await storySignals($, e.base, options, e.title, e.description, e.repo), null, 2) }
    } catch (error) {
      return { result: 'Story gate unavailable: ' + (error instanceof Error ? error.message : String(error)) }
    }
  }).catch(($, e, next) => ({ result: `Story gate unavailable: the hook failed (${next.error.kind}): ${next.error.message}` }))

  on('tool.call', { tool: 'mcp__dev-kit__pr_risk' }, async ($, e) => {
    try {
      const report = await assess($, e.base, options, config, e.slices, e.context, e.testing_policy, e.execution_context, e.risk_experiment, e.risk_policy, e.backend, e.repo)
      return { result: typeof report === 'string' ? report : JSON.stringify(report, null, 2) }
    } catch (error) {
      return unavailable(error instanceof Error ? error.message : String(error))
    }
  }).catch(($, e, next) => unavailable(`the hook failed (${next.error.kind}): ${next.error.message}`))
}

function unavailable(reason: string) {
  return { result: 'Risk assessment unavailable: ' + reason }
}

export async function assess($, base: unknown, options, config, proposed?: unknown, context?: unknown, testingPolicy?: unknown, executionContext?: unknown, riskExperiment?: unknown, riskPolicy?: unknown, requestedBackend?: unknown, repo?: unknown) {
  if (!isSafeRef(base)) throw new Error('`base` must be a branch name, such as main')
  const keys = await providerKeys($, options)
  const chosen = chooseBackends(options, requestedBackend, keys, 'dev-kit')
  if (chosen === 'choose') return choiceNeeded('mcp__dev-kit__pr_risk')

  const cwd = await repoRoot($, repo)
  const ref = await resolveBase($, cwd, base)
  const range = `${ref}...HEAD`
  const [commits, numstat, nameStatus] = await Promise.all([
    git($, cwd, ['log', '--no-color', '--format=%h %s%n%b', `${ref}..HEAD`]),
    // --no-relative: a user's diff.relative=true would limit the diff to the current directory.
    git($, cwd, ['diff', '--no-relative', '--numstat', '-z', '--no-renames', range]),
    git($, cwd, ['diff', '--no-relative', '--name-status', '-z', '-M', range]),
  ])

  const entries = numstat.split('\0').filter(Boolean).map((line) => {
    const [added, deleted, ...path] = line.split('\t')
    return { path: path.join('\t'), binary: added === '-', added: Number(added) || 0, deleted: Number(deleted) || 0 }
  })
  if (!entries.length) throw new Error(`no changes between ${ref} and HEAD in ${cwd}`)

  const isReviewable = (f: { path: string; binary: boolean }) => !f.binary && !isExcluded(f.path)
  const excluded = entries.filter((f) => !isReviewable(f)).map((f) => f.path)
  const reviewable = entries.filter(isReviewable).map((f) => f.path)

  if (!reviewable.length) throw new Error('no reviewable text files in the change')
  let evidence: ExecutionEvidence = []
  if (executionContext !== undefined) {
    const [head, baseCommit] = await Promise.all([git($, cwd, ['rev-parse', 'HEAD^{commit}']), git($, cwd, ['rev-parse', `${ref}^{commit}`])])
    evidence = validateEvidence(executionContext, reviewable, [head.trim(), baseCommit.trim()].filter((r) => /^[0-9a-f]{40,64}$/i.test(r)))
    for (const entry of evidence) for (const source of entry.sources) {
      const content = await git($, cwd, ['show', `${source.ref}:${source.path}`])
      if ((source.symbol && !content.includes(source.symbol)) || source.facts.some((fact) => !content.includes(fact))) throw new Error(`execution_context excerpt not found in ${source.path} at ${source.ref}`)
    }
  }
  const policyName = riskPolicy ?? options?.risk_policy ?? 'calibrated-v1'
  if (policyName !== 'calibrated-v1' && policyName !== 'evidence-v1') throw new Error('unsupported risk_policy')
  const experiment = riskExperiment ?? options?.risk_experiment
  if (experiment !== undefined && experiment !== 'atomic-v1') throw new Error('unsupported risk_experiment')
  const budget = STATE_CHAR_BUDGET - (evidence.length ? EVIDENCE_BUDGET : 0)
  const { files, unread, clipped } = await readDiffs($, cwd, range, reviewable, budget)

  const statuses = fileStatuses(nameStatus, entries)
  await markMajorBumps($, cwd, ref, statuses)
  const clippedCommits = clipCommits(commits.trim())
  const slicing = await sliceChange($, proposed, clippedCommits, files, entries)
  const plan = slicing.slices ? splitSlices(slicing.slices, files, budget) : split(files, budget)
  const parts = plan.parts.length
    ? plan.parts
    : [{ files: [], diff: '(no reviewable text diff: only lockfiles, binary or generated files changed)' }]

  // The placeholder part belongs to no slice, so without any diff text the change is assessed as one.
  const slices = plan.parts.length ? (slicing.slices ?? []) : []
  const cleanedContext = typeof context === 'string' ? stripTrailingRisk(context.trim()).trim() : ''
  const purpose = { context: cleanedContext || undefined, commits: clippedCommits }
  const tests = testsInChange(parts.flatMap((p) => p.files))

  const run = async (name: ProviderName) => {
    // Each provider gets its own cap: their rate limits are separate.
    const request: Asking = { provider: createProvider(name, keys, measuredModels(options)), questions: questions(), limit: limiter(CONCURRENCY) }
    const [{ results, truncatedHunks, truncatedCodeHunks }, intents] = await Promise.all([
      requestParts($, request, parts, slices, evidence, experiment === 'atomic-v1', tests),
      requestIntents($, request, groupsOf(slices, reviewable), statuses, purpose),
    ])

    const policy = typeof testingPolicy === 'string' ? testingPolicy.trim() : ''
    const flagged = policy ? untestedGroups(results, intents, config, slices, reviewable, statuses) : []
    const testsNotRequired = await requestPolicy($, request, flagged, statuses, testPaths(reviewable), policy)
    const notAssessed = [...plan.skippedFiles, ...unread]
    const factorsMissing = results.filter((r) => r.factors === 'failed').length
    const codeMissing = notAssessed.length > 0 || plan.truncatedCodeHunks + truncatedCodeHunks > 0
    const partial = codeMissing || factorsMissing > 0
    const twoAxis = aggregate(results, intents, config, slices, reviewable, statuses, testsNotRequired, !codeMissing, policyName)
    const groups = results.flatMap((r) => (r.factors && r.factors !== 'failed' && r.factors !== 'documentation' ? [r.factors] : []))
    // With every factor request failed the two-axis level stands, so the PR is not cleared by an outage.
    const missing = new Set(results.flatMap((r) => (r.factors === 'failed' ? [r.slice ?? 0] : [])))
    const report = factorsMissing && !groups.length
      ? { ...twoAxis, scorer: 'two-axis fallback' }
      : factorReport(twoAxis, scoreFactors(groups, { slices, files: reviewable, statuses, testsNotRequired, context: cleanedContext }), config.levels, (level) => labelFor(config.labelTemplate, level), missing)
    const experimental = experiment === 'atomic-v1' ? {
      version: 'atomic-v1',
      status: results.some((r) => Object.values(r.experimentalAnswers ?? {}).some((a) => a.status === 'missing')) ? 'incomplete' : 'complete',
      signals: results.map((r) => ({ slice: r.slice, files: r.experimentalFiles, answers: r.experimentalAnswers })),
    } : undefined
    return {
      backend: name,
      ...report,
      riskPolicy: policyName,
      ...(experimental ? { experimental } : {}),
      base: ref,
      lowConfidence: partial || report.confidence < LOW_CONFIDENCE,
      slicing: { source: slicing.source, ...(slicing.reason ? { reason: slicing.reason } : {}) },
      coverage: {
        requests: results.length,
        filesAssessed: reviewable.length - notAssessed.length,
        filesNotAssessed: notAssessed.length,
        filesNotAssessedSample: notAssessed.slice(0, NOT_ASSESSED_SAMPLE),
        filesExcluded: excluded.length,
        truncatedHunks: clipped + plan.truncatedHunks + truncatedHunks,
        factorsMissing,
        partial,
      },
    }
  }

  if (chosen.length === 1) return run(chosen[0])
  const settled = await Promise.allSettled(chosen.map(run))
  const comparison = settled.map((s, i) => (s.status === 'fulfilled' ? summary(s.value) : { backend: chosen[i], error: s.reason instanceof Error ? s.reason.message : String(s.reason) }))
  await logComparison($, cwd, ref, comparison)
  const answered = settled.find((s) => s.status === 'fulfilled')
  if (!answered) throw new Error(comparison.map((c) => `${label(c.backend)}: ${'error' in c ? c.error : ''}`).join('; '))
  return { ...answered.value, comparison }
}

// Each backend's wording of the factor questions was measured on this model alone.
function measuredModels(options) {
  return { ...options, gemini_model: GEMINI_RISK_MODEL, typesafe_model: JEV_RISK_MODEL }
}

export async function storySignals($, base: unknown, options, title?: unknown, description?: unknown, repo?: unknown) {
  if (!isSafeRef(base)) throw new Error('`base` must be a branch name, such as main')
  const keys = await providerKeys($, options)
  const chosen = chooseGateBackends(options, keys)
  const cwd = await repoRoot($, repo)
  const ref = await resolveBase($, cwd, base)
  const range = `${ref}...HEAD`
  const [log, numstat, diffstat, repository] = await Promise.all([
    git($, cwd, ['log', '--reverse', '--no-color', '--format=%s%n%n%b%x00', `${ref}..HEAD`]),
    git($, cwd, ['diff', '--no-relative', '--numstat', '-z', '--no-renames', range]),
    git($, cwd, ['diff', '--no-relative', '--stat=200', '--no-color', range]),
    storyRepository($, cwd),
  ])
  const entries = numstat.split('\0').filter(Boolean).map((line) => {
    const [added, , ...path] = line.split('\t')
    return { path: path.join('\t'), binary: added === '-' }
  })
  if (!entries.length) throw new Error(`no changes between ${ref} and HEAD in ${cwd}`)

  const commits = log.split('\0').map((c) => c.trim()).filter(Boolean).join('\n\n---\n\n')
  const intent = storyIntent(typeof title === 'string' ? title.trim() : '', typeof description === 'string' ? description : '', commits)
  const reviewable = entries.filter((f) => !f.binary && !isExcluded(f.path)).map((f) => f.path)
  const { files, unread } = await readDiffs($, cwd, range, reviewable, storyDiffBudget(intent, repository), MAX_STORY_PARTS)
  const plan = unread.length ? { tooLarge: true as const } : planStory(files, diffstat, intent, repository)

  let result
  if (plan.tooLarge) {
    result = { story: true, reason: 'too large', backend: chosen[0] }
  } else {
    const { answered, failed } = await firstGateAnswer($, chosen, keys, options, plan.states)
    result = {
      ...decide(answered.facts, THRESHOLDS[answered.backend]),
      backend: answered.backend,
      model: answered.model,
      ...(failed.length ? { failed } : {}),
      facts: Object.fromEntries(Object.entries(answered.facts).map(([k, v]) => [k, Math.round(v * 100) / 100])),
    }
  }
  await logStory($, cwd, ref, result)
  return result
}

// One backend decides: the next is asked only when the one before it fails, and is judged by its own thresholds.
async function firstGateAnswer($, chosen: ProviderName[], keys, options, states: Record<string, unknown>[]) {
  const failed: { backend: ProviderName; error: string }[] = []
  for (const name of chosen) {
    try {
      return { answered: await gateFacts($, name, keys, options, states), failed }
    } catch (e) {
      failed.push({ backend: name, error: e instanceof Error ? e.message : String(e) })
    }
  }
  throw new Error(failed.map((f) => `${label(f.backend)}: ${f.error}`).join('; '))
}

async function gateFacts($, name: ProviderName, keys, options, states: Record<string, unknown>[]) {
  const provider = createProvider(name, keys, { ...options, typesafe_model: STORY_MODELS.typesafe, gemini_model: STORY_MODELS.gemini })
  const limit = limiter(CONCURRENCY)
  const parts = await Promise.all(states.map((input) => ask($, provider, storyRequest(input), limit)))
  for (const p of parts) {
    const missing = missingFact(p.answers)
    if (missing) throw new Error(`${provider.label} returned no answer for "${missing}"`)
  }
  return { backend: name, model: parts[0].model, facts: aggregateFacts(parts.map((p) => p.answers)) }
}

// Every decision is kept, with no diff text, so the thresholds can be re-measured against stories the owner kept.
async function logStory($, cwd: string, ref: string, result: Record<string, unknown>) {
  const home = trimmedOption(await $.env.get('HOME'), '')
  if (!home) return
  try {
    const [head, branch, repo] = await Promise.all([git($, cwd, ['rev-parse', 'HEAD']), git($, cwd, ['branch', '--show-current']), manifestRepo($, cwd)])
    await appendLine($, `${home}/${STORY_LOG}`, JSON.stringify({ at: new Date().toISOString(), repo, branch: branch.trim(), head: head.trim(), base: ref, ...result }))
  } catch {
    // A log that cannot be written never costs the user their decision.
  }
}

function summary(r) {
  return {
    backend: r.backend,
    model: r.model,
    level: r.level,
    impact: r.impact?.level,
    likelihood: r.likelihood?.level,
    complexity: r.complexity,
    confidence: r.confidence,
    lowConfidence: r.lowConfidence,
    scorer: r.scorer,
    slices: (r.slices ?? []).map((s) => ({ title: s.title, level: s.level, impact: s.impact?.level ?? s.impact, complexity: s.complexity })),
  }
}

// The log keeps every pair, so agreement between the backends can be measured later; it holds no diff text.
async function logComparison($, cwd: string, ref: string, comparison: Record<string, unknown>[]) {
  const home = trimmedOption(await $.env.get('HOME'), '')
  if (!home) return
  try {
    const [head, branch, repo] = await Promise.all([
      git($, cwd, ['rev-parse', 'HEAD']),
      git($, cwd, ['branch', '--show-current']),
      manifestRepo($, cwd),
    ])
    const entry = { at: new Date().toISOString(), repo, branch: branch.trim(), head: head.trim(), base: ref, results: comparison }
    await appendLine($, `${home}/${COMPARE_LOG}`, JSON.stringify(entry))
  } catch {
    // A log that cannot be written never costs the user their assessment.
  }
}

// GitHub knows what the repository is for; without gh or a network the README at HEAD and the remote's name stand in.
async function storyRepository($, cwd: string): Promise<string> {
  const quiet = { cwd, timeoutMs: 30_000 }
  const [meta, readme, remote] = await Promise.all([
    $.process.run(['gh', 'repo', 'view', '--json', 'nameWithOwner,description,repositoryTopics'], quiet).catch(() => undefined),
    $.process.run(['git', 'show', 'HEAD:README.md'], quiet).catch(() => undefined),
    $.process.run(['git', 'remote', 'get-url', 'origin'], quiet).catch(() => undefined),
  ])
  const github = meta?.exitCode === 0 ? parseRepoMeta(meta.stdout) : undefined
  return repositoryContext({
    name: github?.nameWithOwner || remoteName(remote?.exitCode === 0 ? remote.stdout : '') || (cwd.split('/').pop() ?? ''),
    description: github?.description,
    topics: github?.repositoryTopics?.map((t) => t.name),
    readme: readme?.exitCode === 0 ? readme.stdout : '',
  })
}

function parseRepoMeta(text: string): { nameWithOwner?: string; description?: string; repositoryTopics?: { name: string }[] } | undefined {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const remoteName = (url: string) => url.trim().replace(/\.git$/, '').match(/[:/]([^/:]+\/[^/]+)$/)?.[1] ?? ''

// The proof manifest's `<repo>`, `basename -s .git "$(git remote get-url origin)"`: worktrees share the remote, while
// the toplevel's name differs per worktree.
async function manifestRepo($, cwd: string): Promise<string> {
  const r = await $.process.run(['git', 'remote', 'get-url', 'origin'], { cwd, timeoutMs: 60_000 })
  const name = r.exitCode === 0 ? r.stdout.trim().replace(/\/+$/, '').split('/').pop()?.replace(/\.git$/, '') : ''
  return name || (cwd.split('/').pop() ?? '')
}

type Slicing = { source: 'caller' | 'model' | 'size'; slices?: Slice[]; reason?: string }

// The caller's grouping wins; otherwise a small model groups the files, and without one the diff is packed by size.
async function sliceChange(
  $,
  proposed: unknown,
  commits: string,
  files: FileDiff[],
  entries: { path: string; added: number; deleted: number }[],
): Promise<Slicing> {
  const paths = files.map((f) => f.path)
  if (!paths.length) return { source: 'size' }
  if (Array.isArray(proposed) && proposed.length) return { source: 'caller', slices: assignSlices(proposed, paths) }

  const counts = new Map(entries.map((e) => [e.path, e]))
  const prompt = slicingPrompt(
    commits,
    files.map((f) => ({ path: f.path, added: counts.get(f.path)?.added ?? 0, deleted: counts.get(f.path)?.deleted ?? 0, text: f.text })),
  )
  try {
    const r = await $.model.complete({ model: SLICING_MODEL, system: SLICING_SYSTEM, prompt, maxTokens: 4096, timeoutMs: 60_000 })
    if (!r.isAnswered) return { source: 'size', reason: `slicing model did not answer: ${r.reason}` }
    const slices = parseSlices(r.text, paths)
    if (!slices) return { source: 'size', reason: 'slicing model replied without valid JSON' }
    return { source: 'model', slices: assignSlices(slices, paths) }
  } catch (error) {
    return { source: 'size', reason: `slicing model refused: ${error instanceof Error ? error.message : String(error)}` }
  }
}

// The session's working directory follows the model's `cd`, which can leave the repository for a scratchpad or a
// work dir, so fall back to the directory the session started in. Neither finds a worktree outside the session's
// directories, so a caller-named `repo` wins, and it never falls back: assessing another checkout is worse than none.
async function repoRoot($, repo?: unknown): Promise<string> {
  if (repo !== undefined) {
    if (typeof repo !== 'string' || !/^(\/|[A-Za-z]:[\\/])/.test(repo)) throw new Error('`repo` must be an absolute path')
    const given = await toplevelOf($, repo)
    if (given) return given
    throw new Error(`${repo} is not in a git repository`)
  }
  const here = await toplevelOf($)
  if (here) return here
  const root = await $.session.root()
  const started = await toplevelOf($, root)
  if (started) return started
  throw new Error(`neither the session's working directory (${await $.session.cwd()}) nor the directory it started in (${root}) is in a git repository`)
}

// The host rejects an empty cwd, so the session's own directory is the one asked with none.
async function toplevelOf($, cwd?: string): Promise<string | undefined> {
  const init = cwd === undefined ? { timeoutMs: 60_000 } : { cwd, timeoutMs: 60_000 }
  const r = await $.process.run(['git', 'rev-parse', '--show-toplevel'], init).catch(() => undefined)
  return r?.exitCode === 0 ? r.stdout.trim() : undefined
}

async function resolveBase($, cwd: string, base: string): Promise<string> {
  // origin first: the PR merges into the remote branch, and a stale local copy would widen the range.
  for (const ref of [`origin/${base}`, base]) {
    const r = await $.process.run(['git', 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd })
    if (r.exitCode === 0) return ref
  }
  throw new Error(`base branch "${base}" not found locally or on origin; run git fetch origin`)
}

async function readDiffs($, cwd: string, range: string, paths: string[], budget: number, maxParts = MAX_PARTS): Promise<{ files: FileDiff[]; unread: string[]; clipped: number }> {
  const files: FileDiff[] = []
  const unread: string[] = []
  let charsRead = 0
  let clipped = 0
  // Stop reading once the diff cannot fit in maxParts requests; the rest is reported as not assessed.
  for (const path of paths) {
    if (charsRead > budget * maxParts) {
      unread.push(path)
      continue
    }
    const diff = await git($, cwd, ['diff', '--no-relative', '-U1', '--no-color', '--no-ext-diff', '--no-renames', range, '--', `:(top,literal)${path}`])
    const bulk = clipBulk(path, diff.trimEnd(), budget)
    if (bulk.clipped) clipped += 1
    charsRead += bulk.text.length
    files.push({ path, text: bulk.text })
  }
  return { files, unread, clipped }
}

// Whole files, not diff lines: a lock-file hunk can show a version without the provider block it belongs to.
async function markMajorBumps($, cwd: string, ref: string, statuses: Map<string, FileStatus>) {
  const manifests = [...statuses].filter(([path, s]) => s.status === 'modified' && isDependencyManifest(path))
  if (!manifests.length) return
  const base = (await git($, cwd, ['merge-base', ref, 'HEAD'])).trim()
  for (const [path, status] of manifests) {
    const [before, after] = await Promise.all([git($, cwd, ['show', `${base}:${path}`]), git($, cwd, ['show', `HEAD:${path}`])])
    const bumps = majorBumps(path, before, after)
    if (bumps.length) status.majorBumps = bumps
  }
}

type ExtendedPartResult = PartResult & {
  experimentalFiles?: string[]
  experimentalAnswers?: ReturnType<typeof experimentalAnswers>
  factors?: FactorGroup | 'documentation' | 'failed'
}

// The diff, factor, intent and policy pools nest and run side by side, so they share one limit per provider.
type Asking = { provider: DecisionProvider; questions: Questions; limit: Limit }

const askWith = ($, request: Asking, decision: DecisionRequest) => ask($, request.provider, decision, request.limit)

async function requestParts(
  $,
  request: Asking,
  parts: { files: string[]; diff: string; slice?: number }[],
  slices: Slice[],
  evidence: ExecutionEvidence,
  experiment: boolean,
  tests: string[],
): Promise<{ results: ExtendedPartResult[]; truncatedHunks: number; truncatedCodeHunks: number }> {
  let truncatedHunks = 0
  let truncatedCodeHunks = 0
  const askPart = async (part: { files: string[]; diff: string; slice?: number }, depth: number): Promise<ExtendedPartResult[]> => {
    const relevantEvidence = evidenceForFiles(evidence, part.files)
    const state = { ...partState(part, part.slice === undefined ? undefined : slices[part.slice].title), ...(relevantEvidence.length ? { execution_context: relevantEvidence } : {}) }
    let response
    try {
      response = await askWith($, request, { input: state, questions: experiment ? { ...request.questions, ...atomicQuestions() } : request.questions })
    } catch (error) {
      if (!(error instanceof DecisionError && error.kind === 'too_long' && depth < MAX_SPLIT_DEPTH)) throw error
      const halves = halve(part)
      if (!halves.parts.some((h) => h.diff.length < part.diff.length)) throw error
      truncatedHunks += halves.truncatedHunks
      truncatedCodeHunks += halves.truncatedCodeHunks
      const answered: ExtendedPartResult[] = []
      for (const h of halves.parts) answered.push(...(await askPart({ ...h, slice: part.slice }, depth + 1)))
      return answered
    }
    const { answers } = response
    const missing = missingAnswer(answers)
    if (missing) throw new Error(`${request.provider.label} returned no numeric answer for "${missing}" (slice ${part.slice === undefined ? '-' : part.slice + 1})`)
    const signals = experiment ? experimentalAnswers(answers) : undefined
    // After the diff request, on the state that fitted: a part halved for length gets factor answers per half.
    const factors = await requestFactors($, request, state, tests, part.slice)
    return [{
      model: response.model,
      answers,
      slice: part.slice,
      factors,
      ...(experiment ? { experimentalFiles: part.files, experimentalAnswers: signals } : {}),
    }]
  }
  const results = (await pool(parts, CONCURRENCY, (part) => askPart(part, 0))).flat()
  return { results, truncatedHunks, truncatedCodeHunks }
}

// Each repeat is the factor request plus, for a part with code, the testability request. A failed request drops only
// its own answers, and the part counts as missing when no repeat answered.
async function requestFactors($, request: Asking, state: { slice?: string; files: string[]; diff: string }, tests: string[], slice?: number): Promise<FactorGroup | 'documentation' | 'failed'> {
  const built = factorRequests(state, tests)
  if (!built) return 'documentation'
  const { testOnly, requests } = built
  const repeats = await Promise.all(Array.from({ length: FACTOR_REPEATS }, async () => {
    const settled = await Promise.allSettled(requests.map(async (r) => (await askWith($, request, r)).answers))
    const answered = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []))
    return answered.length ? Object.assign({}, ...answered) : undefined
  }))
  const answered = repeats.filter((r) => r !== undefined)
  return (answered.length && factorGroup(averageAnswers(answered), testOnly, slice)) || 'failed'
}

// One request per slice, beside the diff requests: the purpose and file statistics are small, so a slice never needs two.
async function requestIntents(
  $,
  request: Asking,
  groups: { title?: string; files: string[] }[],
  statuses,
  purpose: { context?: string; commits: string },
): Promise<IntentResult[]> {
  const questions = intentQuestions()
  return pool(groups, CONCURRENCY, async (group, i) => {
    const others = groups.flatMap((g, j) => (j !== i && g.title ? [g.title] : []))
    const { answers } = await askWith($, request, { input: intentState(group, statuses, purpose, others), questions })
    const missing = missingIntent(answers)
    if (missing) throw new Error(`${request.provider.label} returned no numeric answer for "${missing}" (slice ${i + 1} of ${groups.length})`)
    return { answers, group: i }
  })
}

// A failed policy request keeps the flag: the code's own rule already found logic without a test.
async function requestPolicy(
  $,
  request: Asking,
  flagged: { group: number; title?: string; files: string[]; types: string[] }[],
  statuses,
  tests: string[],
  policy: string,
): Promise<Set<number>> {
  const questions = policyQuestions()
  const cleared = await pool(flagged, CONCURRENCY, async (g) => {
    try {
      const { answers } = await askWith($, request, { input: policyState(g, statuses, g.types, tests, policy), questions })
      return testsNeeded(answers) ? undefined : g.group
    } catch {
      return undefined
    }
  })
  return new Set(cleared.filter((g): g is number => g !== undefined))
}

async function git($, cwd: string, args: string[]): Promise<string> {
  const r = await $.process.run(['git', ...args], { cwd, timeoutMs: 60_000 })
  if (r.exitCode !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim().slice(0, 300)}`)
  return r.stdout
}
