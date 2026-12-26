import type { Question, DecisionRequest } from './decision.ts'

// Each backend's model reads a question differently, so each is asked the wording measured on it. The texts are the
// ones the model-choice eval scored: changing a word means measuring again.

type ChoiceQuestion = Question & { type: 'choice' }
type Variants = DecisionRequest['variants']
type Texts = Record<string, string>

const JEV_MODEL_INSTRUCTIONS =
  'How much of the judgement behind a correct result does `task` leave to the coding agent? A task can say clearly what is wanted and still leave the hard thinking to the agent. When `task` mixes kinds of work, judge the hardest one. When it is unclear whether the solution is already designed, treat it as open. Judge the work, not how long `task` is.'
const JEV_TIERS: Texts = {
  high: 'The agent has to reach the conclusions or decisions itself: turning a ticket or requirements into a plan, building something whose design is still open, designing a solution or comparing approaches, judging whether a design or decision is sound, finding the cause of a fault, looking for problems with no rules supplied, or checking a change for only one demanding kind of problem, even when rules for it are supplied. A shallow answer would still look like a finished job.',
  medium:
    'The solution is already designed, the review rules are already supplied, or the questions are purely factual: building what a finished plan, design, specification or contract lays out; reviewing a whole change against a supplied table of rules; or answering stated factual questions, each from a source that states the answer.',
  low: 'Small, mechanical work with one obvious way to do it, where a mistake shows at once: a simple edit, a rename, a lookup or running a given command.',
}

const JEV_EFFORT_INSTRUCTIONS =
  'How much reasoning does the work in `task` need? Judge the work itself, not how long `task` is.'
const JEV_EFFORTS: Texts = {
  none: 'A fixed action that needs no reasoning, such as running a given command.',
  minimal: 'A trivial edit or lookup that is spelled out exactly.',
  low: 'Small, mechanical work with one obvious way to do it.',
  medium:
    'Work from decisions already written down: building to a finished plan or contract, answering stated factual questions from sources, or reviewing a whole change against a supplied table of rules, even when it is long.',
  high: 'Work that leaves real judgement to the agent: planning, designing, comparing alternatives, finding an unknown cause, looking for problems with no rules supplied, or checking a change for only one demanding kind of problem, even when rules for it are supplied.',
  xhigh: 'Design or investigation with many interacting constraints held together, where a mistake is costly and hard to notice.',
  max: 'A single exceptionally hard problem on which serious earlier attempts have failed.',
  ultra: 'An exceptionally hard and very broad problem with several deep lines of investigation.',
  persistent: 'Exceptionally long work that the task says must be pursued until a stated goal is reached.',
}

const GEMINI_MODEL_INSTRUCTIONS =
  'Which is the least capable model that can do the work in `task` without the result having to be redone or misleading anyone? Judge by how much is still left to decide, rather than by the length of the description or the number of parts. When `task` points to a file or ticket that is not shown, judge by what it asks to be done with it: carrying out an agreed plan or contract is settled work, while writing a plan or design from a ticket is open work.'
const GEMINI_TIERS: Texts = {
  high: 'The most capable model: the goal or approach is still open, as in planning from a ticket, designing or comparing architectures, or searching for problems with no rules saying what to look for; or the work checks a change for one demanding kind of problem, even when its rules are supplied, or produces a result whose mistakes would go unnoticed.',
  medium: 'A balanced model: the goal and approach are already set, but the work takes several steps and some judgement, such as carrying out an agreed plan or contract, researching a bounded question with sources, or reviewing a whole change across many topics against a supplied table of rules.',
  low: 'The fastest and cheapest model: one obvious approach and little to get wrong, such as a lookup, a summary or a mechanical edit.',
}

const GEMINI_EFFORT_INSTRUCTIONS =
  'How much reasoning effort does the work in `task` need on the model named in `model`?'
const GEMINI_EFFORTS: Texts = {
  none: 'An immediate answer: a lookup or a one-step edit.',
  minimal: 'Almost no reasoning: a lookup or a one-step edit.',
  low: 'A little reasoning: small, mechanical work with one obvious approach.',
  medium: 'Moderate reasoning: work of several steps whose direction is already set, such as carrying out an agreed plan, researching a bounded question or reviewing a whole change across many topics against a supplied table of rules.',
  high: 'Long reasoning: hard or ambiguous work where approaches have to be weighed, problems found with no rules saying what to look for, or a change checked for one demanding kind of problem, even when its rules are supplied.',
  xhigh: 'Very long reasoning: hard and open work with many interacting parts, where a mistake is costly.',
  max: 'The longest reasoning: the hardest open problems, where quality matters far more than time.',
}

/** `tierOf` gives an option's tier, or undefined for a model no tier maps to. */
export function modelVariants(shared: ChoiceQuestion, tierOf: (key: string) => string | undefined): Variants {
  // Jev's tier texts replace the model id, so a list with an untiered model in it keeps the shared question.
  const isTiered = Object.keys(shared.options).every(tierOf)
  const jev = reworded(shared, JEV_MODEL_INSTRUCTIONS, (key) => JEV_TIERS[tierOf(key)!])
  const gemini = reworded(shared, GEMINI_MODEL_INSTRUCTIONS, (key, text) => {
    const tier = tierOf(key)
    return tier ? `${GEMINI_TIERS[tier]} Model: ${text}` : text
  })
  return variants(isTiered ? jev : shared, gemini)
}

export function effortVariants(shared: ChoiceQuestion, defaultEffort: string | undefined): Variants {
  const jev = reworded(shared, JEV_EFFORT_INSTRUCTIONS, (effort, text) => JEV_EFFORTS[effort] ?? text)
  const gemini = reworded(shared, GEMINI_EFFORT_INSTRUCTIONS, (effort, text) => {
    const wording = GEMINI_EFFORTS[effort]
    if (!wording) return text
    return effort === defaultEffort ? `${wording} This is the model's default.` : wording
  })
  return variants(jev, gemini)
}

function variants(typesafe: ChoiceQuestion, gemini: ChoiceQuestion): Variants {
  return { typesafe: { questions: { choice: typesafe } }, gemini: { questions: { choice: gemini } } }
}

function reworded(shared: ChoiceQuestion, instructions: string, describe: (key: string, text: string) => string): ChoiceQuestion {
  const options = Object.fromEntries(Object.entries(shared.options).map(([key, text]) => [key, describe(key, text)]))
  return { ...shared, instructions, options }
}
