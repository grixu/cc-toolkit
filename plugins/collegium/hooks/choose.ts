import { effectivePalette, TIERS, type Backend, type PaletteConfig } from './config.ts'
import { effortVariants, modelVariants } from './choice-wording.ts'
import { ask, limiter, type DecisionProvider, type DecisionRequest, type ProviderName, type Question } from './decision.ts'
import type { Model, Palette } from './harness.ts'
import { chooseBackends, createProvider, hasAnyKey, providerKeys } from './providers/index.ts'

const FALLBACK_MODEL = 'haiku'

// `default` means nobody chose: the harness uses its own default, or for a harness spanning providers the model
// falls back to the pool's medium tier or first candidate.
export type Source = 'caller' | 'decision' | 'default'

export type Choice = {
  model?: string
  effort?: string
  // `caller` when nothing was asked; otherwise the backend that answered, or `haiku`.
  chosenBy: string
  source: { model: Source; effort: Source }
}

export type PaletteChoice = {
  palette: Palette // the harness's catalogue for one provider, before exclusions
  config: PaletteConfig
}

export type ChoiceRequest = {
  // One palette, or several whose models compete when the harness spans providers; with `model`, its palette.
  palettes: PaletteChoice[]
  backend: Backend
  model?: string
  effort?: string
  task: string
  // The harness's own default model may belong to a provider outside the pool, so a run always names one.
  requireModel?: boolean
}

// One option the model question offers: a tier name with a mapping, otherwise the model id itself.
type Candidate = { key: string; model: Model; tier?: string }

export async function choose($, req: ChoiceRequest): Promise<Choice> {
  const given = req.model ? catalogueModel(req.palettes[0].palette, req.model) : undefined
  if (given && req.effort && !given.efforts.includes(req.effort)) {
    throw new Error(`${given.id} has no effort ${req.effort}; it supports ${given.efforts.join(', ') || 'none'}`)
  }
  if (given && (req.effort || !given.efforts.length)) {
    return { model: given.id, ...(req.effort ? { effort: req.effort } : {}), chosenBy: 'caller', source: sources(req, 'default') }
  }

  const candidates = given ? [] : modelCandidates(req)
  try {
    const provider = await decisionProvider($, req.backend)
    if (provider) return await askBackend($, provider, req, given, candidates)
  } catch {
    // A configured backend without its key, or a failed or unusable answer, gets the same fallback as no key at all.
  }
  return askHaiku($, req, given, candidates)
}

function catalogueModel(palette: Palette, id: string): Model {
  const model = palette.models.find((m) => m.id === id)
  if (!model) throw new Error(`unknown model ${id}; the ${palette.provider} catalogue holds ${palette.models.map((m) => m.id).join(', ')}`)
  return model
}

function paletteCandidates({ palette: catalogue, config }: PaletteChoice): Candidate[] {
  const palette = effectivePalette(catalogue, config)
  const byId = new Map(palette.models.map((m) => [m.id, m]))
  const tiers = TIERS.flatMap((tier) => {
    const model = byId.get(config.tiers[tier] ?? '')
    return model ? [{ key: tier, model, tier }] : []
  })
  return tiers.length ? tiers : palette.models.map((model) => ({ key: model.id, model }))
}

// Across several palettes two may map the same tier, so each option is keyed by its model id.
function modelCandidates(req: ChoiceRequest): Candidate[] {
  const all =
    req.palettes.length === 1
      ? paletteCandidates(req.palettes[0])
      : req.palettes.flatMap((p) => paletteCandidates(p).map((c) => ({ ...c, key: c.model.id })))
  const fitting = req.effort ? all.filter((c) => c.model.efforts.includes(req.effort!)) : all
  if (!fitting.length) {
    const names = req.palettes.map((p) => p.palette.provider).join(', ')
    throw new Error(`no model in the ${names} palette${req.palettes.length > 1 ? 's' : ''}${req.effort ? ` supports effort ${req.effort}` : ''}`)
  }
  return fitting
}

// The models the wordings in choice-wording.ts were measured on.
const CHOICE_MODELS = { typesafe_model: 'jev-1.16.0', gemini_model: 'gemini-decision-2' }

// Under `auto`, best first: on the 26-task check Gemini picked the labelled tier 17 times, Jev 12 to 15 over three runs.
// The check is small, so the margin is thin.
const CHOICE_AUTO_ORDER: readonly ProviderName[] = ['gemini', 'typesafe']

async function decisionProvider($, backend: Backend): Promise<DecisionProvider | undefined> {
  const keys = await providerKeys($)
  if (!hasAnyKey(keys)) return undefined
  const [name] = chooseBackends({ decision_backend: backend }, undefined, keys, CHOICE_AUTO_ORDER)
  return createProvider(name, keys, CHOICE_MODELS)
}

function describe(model: Model): string {
  const efforts = model.efforts.length ? `efforts ${model.efforts.join(', ')}` : 'no reasoning effort'
  return `${model.id}; ${efforts}${model.defaultEffort ? `; default effort ${model.defaultEffort}` : ''}`
}

function describeCandidate(c: Candidate, keyedById: boolean): string {
  return keyedById && c.tier ? `tier ${c.tier}: ${describe(c.model)}` : describe(c.model)
}

const MODEL_INSTRUCTIONS =
  'Pick the model that fits the task: the most capable for hard, open-ended or high-stakes work, a cheaper and faster one for small, well-defined work.'
const EFFORT_INSTRUCTIONS =
  'Pick the reasoning effort the task needs on this model: higher for hard, multi-step or ambiguous work, lower for small, mechanical work.'

async function askBackend($, provider: DecisionProvider, req: ChoiceRequest, given: Model | undefined, candidates: Candidate[]): Promise<Choice> {
  const limit = limiter(1)
  const pick = async (question: Question & { type: 'choice' }, variants: DecisionRequest['variants'], input: Record<string, unknown>): Promise<string> => {
    const res = await ask($, provider, { input, questions: { choice: question }, variants }, limit)
    const answer = res.answers.choice
    if (answer?.type !== 'choice' || !(answer.choice in question.options)) throw new Error('the backend answered outside the options')
    return answer.choice
  }
  let model = given
  if (!model) {
    const options = Object.fromEntries(candidates.map((c) => [c.key, describeCandidate(c, c.key !== c.tier)]))
    const question = { type: 'choice' as const, instructions: MODEL_INSTRUCTIONS, options }
    const tierOf = (key: string) => candidates.find((c) => c.key === key)?.tier
    const key = await pick(question, modelVariants(question, tierOf), { task: req.task })
    model = candidates.find((c) => c.key === key)!.model
  }
  let effort = req.effort
  if (!effort && model.efforts.length) {
    const options = Object.fromEntries(model.efforts.map((e) => [e, e === model!.defaultEffort ? `${e} (the model's default)` : e]))
    const question = { type: 'choice' as const, instructions: EFFORT_INSTRUCTIONS, options }
    effort = await pick(question, effortVariants(question, model.defaultEffort), { task: req.task, model: model.id })
  }
  return withEffort(model.id, effort, provider.name, req)
}

// A model with no reasoning efforts takes no effort flag, so its effort reads as the harness's default.
function withEffort(model: string, effort: string | undefined, chosenBy: string, req: ChoiceRequest): Choice {
  const source = sources(req, 'decision')
  return effort ? { model, effort, chosenBy, source } : { model, chosenBy, source: { ...source, effort: 'default' } }
}

function sources(req: ChoiceRequest, missing: Source): Choice['source'] {
  return { model: req.model ? 'caller' : missing, effort: req.effort ? 'caller' : missing }
}

const HAIKU_SYSTEM =
  'You choose the model and reasoning effort for a coding agent run. Reply with only a JSON object {"model": "<id>", "effort": "<effort>"} using an id and an effort from the list given.'

// One call for both values; a usable model is kept even when its effort is not, which is left to the default.
async function askHaiku($, req: ChoiceRequest, given: Model | undefined, candidates: Candidate[]): Promise<Choice> {
  const allowed = given ? [given] : candidates.map((c) => c.model)
  const lines = given ? [`- ${describe(given)}`] : candidates.map((c) => `- ${describeCandidate(c, c.key !== c.tier)}`)
  const prompt = [
    `Task:\n${req.task}`,
    given ? `The model is fixed: ${given.id}. Choose only the effort.` : 'Models:',
    ...lines,
    req.effort ? `The effort is fixed: ${req.effort}.` : '',
  ]
    .filter(Boolean)
    .join('\n')
  const answer = await haikuAnswer($, prompt)
  const model = given ?? allowed.find((m) => m.id === answer?.model)
  const effort = req.effort ?? (model?.efforts.includes(answer?.effort as string) ? (answer!.effort as string) : undefined)
  if (model && !effort) return withEffort(model.id, undefined, FALLBACK_MODEL, req)
  if (!model) {
    const fallback = req.requireModel ? (candidates.find((c) => c.tier === 'medium') ?? candidates[0])?.model : undefined
    return {
      ...(fallback ? { model: fallback.id } : {}),
      ...(req.effort ? { effort: req.effort } : {}),
      chosenBy: FALLBACK_MODEL,
      source: sources(req, 'default'),
    }
  }
  return { model: model.id, effort, chosenBy: FALLBACK_MODEL, source: sources(req, 'decision') }
}

async function haikuAnswer($, prompt: string): Promise<{ model?: unknown; effort?: unknown } | undefined> {
  try {
    const r = await $.model.complete({ model: FALLBACK_MODEL, system: HAIKU_SYSTEM, prompt, maxTokens: 200, timeoutMs: 60_000 })
    if (!r?.isAnswered) return undefined
    const json = String(r.text).match(/\{[\s\S]*\}/)
    const value = json ? JSON.parse(json[0]) : undefined
    return value && typeof value === 'object' ? value : undefined
  } catch {
    return undefined
  }
}
