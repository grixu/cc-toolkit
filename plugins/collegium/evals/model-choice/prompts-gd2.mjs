import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

const TIERS = {
  high: 'The most capable model: hard, open-ended or high-stakes work, such as design, a subtle bug or a change across many parts.',
  medium: 'A balanced model: ordinary work with a clear goal that still takes judgement, such as a feature, a review or a multi-step fix.',
  low: 'The fastest and cheapest model: small, well-defined work, such as a lookup, a summary or a mechanical edit.',
}

const EFFORTS = {
  none: 'An immediate answer: a lookup or a one-step edit.',
  minimal: 'Almost no reasoning: a lookup or a one-step edit.',
  low: 'A little reasoning: small, mechanical work with one obvious approach.',
  medium: 'Moderate reasoning: several steps with a clear goal and few open choices.',
  high: 'Long reasoning: hard or ambiguous work where approaches have to be weighed.',
  xhigh: 'Very long reasoning: hard work with many interacting parts, where a mistake is costly.',
  max: 'The longest reasoning: the hardest open problems, where quality matters far more than time.',
}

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
      ? withOptions(question, 'How much reasoning effort does the work in `task` need on the model named in `model`?', describeEffort)
      : withOptions(question, 'Which model fits the work in `task`? Judge the difficulty and stakes of the work, rather than the length of its description.', describeTier),
})
