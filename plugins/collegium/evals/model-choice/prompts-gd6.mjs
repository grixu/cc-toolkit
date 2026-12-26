// Written for gemini-decision-2: gd3's wording, where the number of parts no longer argues for the strongest tier
// and checking a change against supplied rules is named under the mid-range one.
import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

const TIERS = {
  high: 'The most capable model: the goal or approach is still open, as in planning from a ticket, designing or comparing architectures, or searching for problems with no rules saying what to look for; or the work checks a change for one demanding kind of problem, even when its rules are supplied, or produces a result whose mistakes would go unnoticed.',
  medium: 'A balanced model: the goal and approach are already set, but the work takes several steps and some judgement, such as carrying out an agreed plan or contract, researching a bounded question with sources, or reviewing a whole change across many topics against a supplied table of rules.',
  low: 'The fastest and cheapest model: one obvious approach and little to get wrong, such as a lookup, a summary or a mechanical edit.',
}

const EFFORTS = {
  none: 'An immediate answer: a lookup or a one-step edit.',
  minimal: 'Almost no reasoning: a lookup or a one-step edit.',
  low: 'A little reasoning: small, mechanical work with one obvious approach.',
  medium: 'Moderate reasoning: work of several steps whose direction is already set, such as carrying out an agreed plan, researching a bounded question or reviewing a whole change across many topics against a supplied table of rules.',
  high: 'Long reasoning: hard or ambiguous work where approaches have to be weighed, problems found with no rules saying what to look for, or a change checked for one demanding kind of problem, even when its rules are supplied.',
  xhigh: 'Very long reasoning: hard and open work with many interacting parts, where a mistake is costly.',
  max: 'The longest reasoning: the hardest open problems, where quality matters far more than time.',
}

const MODEL_INSTRUCTIONS =
  'Which is the least capable model that can do the work in `task` without the result having to be redone or misleading anyone? Judge by how much is still left to decide, rather than by the length of the description or the number of parts. When `task` points to a file or ticket that is not shown, judge by what it asks to be done with it: carrying out an agreed plan or contract is settled work, while writing a plan or design from a ticket is open work.'

const EFFORT_INSTRUCTIONS = 'How much reasoning effort does the work in `task` need on the model named in `model`?'

const describeEffort = (key, production) => {
  const effort = EFFORTS[key]
  if (!effort) return production
  return production.endsWith("(the model's default)") ? `${effort} This is the model's default.` : effort
}

const describeTier = (key, production) => {
  const tier = TIERS[key] ?? TIERS[/^tier (high|medium|low):/.exec(production)?.[1]]
  return tier ? `${tier} Model: ${production}` : production
}

const withOptions = (question, instructions, describe) => ({
  ...question,
  instructions,
  options: Object.fromEntries(Object.entries(question.options).map(([key, production]) => [key, describe(key, production)])),
})

export const { apply, restoreAnswers } = promptVersion({
  questions: (_key, question, input) =>
    'model' in input
      ? withOptions(question, EFFORT_INSTRUCTIONS, describeEffort)
      : withOptions(question, MODEL_INSTRUCTIONS, describeTier),
})
