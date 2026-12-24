import { DecisionError, ask, limiter, type Answers, type DecisionProvider, type Limit } from './decision.ts'
import {
  CONCURRENCY,
  DIFFSTAT_CHAR_BUDGET,
  MAX_SPLIT_DEPTH,
  STATE_CHAR_BUDGET,
  clip,
  git,
  halve,
  isExcluded,
  isSafeRef,
  pool,
  readDiffs,
  repoRoot,
  resolveBase,
  split,
  type Part,
} from './jev.ts'
import { createProvider, hasAnyKey, label, missingKey, providerKeys, type Keys, type ProviderName } from './providers/index.ts'
import { AUTO_ORDER, CUTOFFS, PROOF_MODELS, PROOF_MODES, aggregate, missingFact, proofRequest } from './signals.ts'

const TOOL = 'proof_signals'
// The diffstat travels in every part, so the diff gets what is left of the state.
const DIFF_CHAR_BUDGET = STATE_CHAR_BUDGET - DIFFSTAT_CHAR_BUDGET
const DESCRIPTION =
  "Ask a decision model, Gemini Decision or TypeSafe Jev, which kinds of proof a branch's change needs. Sends the diffstat and diff of <base>...HEAD, without lockfiles and generated files, and returns JSON: for screenshots, video, api and terminal a signal (suggest, reject or uncertain) with its probability, whether the change affects program behaviour at all and whether that suppresses the others, the backend and model that answered, any backend that failed before it, and how much of the diff was assessed. Call it when planning proof for a pull request."

export function register(on, options) {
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
            },
            required: ['base'],
          },
        })
      } catch {
        // A refused registration leaves the session without the tool, and prepare-proof judges from the diff alone.
      }
    }
    return next(e)
  })

  on('tool.call', { tool: `mcp__pr-proof__${TOOL}` }, async ($, e) => {
    try {
      return { result: JSON.stringify(await proofSignals($, e.base, options, e.repo), null, 2) }
    } catch (error) {
      return unavailable(error instanceof Error ? error.message : String(error))
    }
  }).catch(($, e, next) => unavailable(`the hook failed (${next.error.kind}): ${next.error.message}`))
}

function unavailable(reason: string) {
  return { result: 'Proof signals unavailable: ' + reason }
}

async function proofSignals($, base: unknown, options, repo?: unknown) {
  if (!isSafeRef(base)) throw new Error('`base` must be a branch name, such as main')
  const keys = await providerKeys($, options)
  const chosen = chooseProofBackends(options, keys)

  const cwd = await repoRoot($, repo)
  const ref = await resolveBase($, cwd, base)
  const range = `${ref}...HEAD`
  // --no-relative: a user's diff.relative=true would limit the diff to the current directory.
  const [diffstat, numstat] = await Promise.all([
    git($, cwd, ['diff', '--no-relative', '--stat=200', '--no-color', range]),
    git($, cwd, ['diff', '--no-relative', '--numstat', '-z', '--no-renames', range]),
  ])

  const entries = changedEntries(numstat)
  if (!entries.length) throw new Error(`no changes between ${ref} and HEAD in ${cwd}`)
  const reviewable = entries.filter((f) => !f.binary && !isExcluded(f.path)).map((f) => f.path)
  const filesExcluded = entries.length - reviewable.length
  if (!reviewable.length) throw new Error('no reviewable text files in the change')

  const { files, unread } = await readDiffs($, cwd, range, reviewable, DIFF_CHAR_BUDGET)
  const plan = split(files, DIFF_CHAR_BUDGET)
  if (!plan.parts.length) throw new Error('no reviewable text diff: only mode changes or empty files')

  const context = { diffstat: clip(diffstat.trimEnd(), DIFFSTAT_CHAR_BUDGET) }
  const coverage = (parts: number, truncatedHunks: number) => {
    const filesNotAssessed = plan.skippedFiles.length + unread.length
    return { parts, filesNotAssessed, filesExcluded, truncatedHunks, partial: filesNotAssessed > 0 || truncatedHunks > 0 }
  }
  const run = async (name: ProviderName) => {
    // Each provider gets its own cap: their rate limits are separate.
    const asking: Asking = { provider: createProvider(name, keys, measuredModels(options)), limit: limiter(CONCURRENCY) }
    const asked = await pool(plan.parts, CONCURRENCY, (part) => askPart($, asking, context, part, 0))
    const results = asked.flatMap((a) => a.answered)
    const truncatedHunks = asked.reduce((sum, a) => sum + a.truncatedHunks, plan.truncatedHunks)
    return { backend: name, model: results[0].model, ...aggregate(results.map((r) => r.answers), CUTOFFS[name]), coverage: coverage(results.length, truncatedHunks) }
  }

  const failed: { backend: ProviderName; error: string }[] = []
  for (const name of chosen) {
    try {
      return { ...(await run(name)), ...(failed.length ? { failed } : {}) }
    } catch (error) {
      if (chosen.length === 1) throw error
      failed.push({ backend: name, error: error instanceof Error ? error.message : String(error) })
    }
  }
  throw new Error(failed.map((f) => `${label(f.backend)}: ${f.error}`).join('; '))
}

// One backend answers. Under auto, the next one with a key is asked only when the one before it fails, and each is read
// with its own cutoffs.
export function chooseProofBackends(options, keys: Keys): ProviderName[] {
  const configured = typeof options?.decision_backend === 'string' ? options.decision_backend.trim() : ''
  const mode = (PROOF_MODES as readonly string[]).includes(configured) ? configured : 'auto'
  if (mode !== 'auto') {
    if (!keys[mode]) throw new Error(missingKey(mode as ProviderName, 'pr-proof'))
    return [mode as ProviderName]
  }
  const names = AUTO_ORDER.filter((name) => keys[name])
  if (!names.length) throw new Error(AUTO_ORDER.map((name) => missingKey(name, 'pr-proof')).join('; or '))
  return names
}

export function measuredModels(options) {
  return { ...options, gemini_model: PROOF_MODELS.gemini, typesafe_model: PROOF_MODELS.typesafe }
}

function changedEntries(numstat: string): { path: string; binary: boolean }[] {
  return numstat.split('\0').filter(Boolean).map((line) => {
    const [added, , ...path] = line.split('\t')
    return { path: path.join('\t'), binary: added === '-' }
  })
}

type Asking = { provider: DecisionProvider; limit: Limit }
type Answered = { model: string; answers: Answers }

async function askPart(
  $,
  asking: Asking,
  context: { diffstat: string },
  part: Part,
  depth: number,
): Promise<{ answered: Answered[]; truncatedHunks: number }> {
  let response
  try {
    response = await ask($, asking.provider, proofRequest(part, context), asking.limit)
  } catch (error) {
    if (!(error instanceof DecisionError && error.kind === 'too_long' && depth < MAX_SPLIT_DEPTH)) throw error
    const halves = halve(part)
    if (!halves.parts.some((h) => h.diff.length < part.diff.length)) throw error
    const answered: Answered[] = []
    let truncatedHunks = halves.truncatedHunks
    for (const h of halves.parts) {
      const sub = await askPart($, asking, context, h, depth + 1)
      answered.push(...sub.answered)
      truncatedHunks += sub.truncatedHunks
    }
    return { answered, truncatedHunks }
  }
  const missing = missingFact(response.answers)
  if (missing) throw new Error(`${asking.provider.label} returned no numeric answer for "${missing}"`)
  return { answered: [{ model: response.model, answers: response.answers }], truncatedHunks: 0 }
}
