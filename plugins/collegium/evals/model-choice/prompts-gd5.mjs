// Written for gemini-decision-2: tiers told apart by whether the task hands over its key decisions or leaves them open.
// Tiered options drop the model name and effort list, so a familiar name has less pull; id keys still show it.
import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

const TIERS = {
  high: 'The strongest and most expensive model. For work that has to make the important decisions itself: plan from an open problem or ticket, design or compare architectures, search for problems nobody has pointed at, check a change for one demanding kind of problem even when the rules for it are supplied, or produce a result whose mistakes would go unnoticed.',
  medium: 'A solid mid-range model. For substantial work where how to do it is already decided, not only what is wanted: implement an agreed plan, contract or specification, research a bounded question and cite sources, or review a whole change across many topics against a supplied table or checklist of rules.',
  low: 'The fastest and cheapest model. For small, mechanical work with one obvious way to do it, such as a simple lookup, running given commands and reporting the result, a rename or a small edit that is already spelled out, however long the brief.',
}

const EFFORTS = {
  none: 'No reasoning: a direct answer or a single obvious action.',
  minimal: 'Almost no reasoning: a simple lookup or a one-step edit.',
  low: 'A little reasoning: small, mechanical work with one obvious way to do it.',
  medium: 'Moderate reasoning: work whose direction is already set, such as implementing an agreed plan, researching a bounded question or reviewing a whole change across many topics against a supplied table or checklist of rules.',
  high: 'Long reasoning: the approach is open and has to be worked out or weighed, or problems that are easy to miss have to be found, even when the rules for them are supplied.',
  xhigh: 'Very long reasoning: open and hard work with many interacting parts, where a mistake would be hard to notice.',
  max: 'The longest reasoning: only the hardest open problems, where quality matters far more than time and cost.',
}

const MODEL_INSTRUCTIONS =
  'Which model should do the work described in `task`? Choose one strong enough that nobody has to redo the work or is misled by it, and no stronger. Judge the work itself, above all whether how to do it is already decided or still has to be worked out; a clear or detailed description does not make open work settled, and a long one does not make small work hard. When `task` points to a file you cannot see, judge by what it asks to be done with that file: carrying out a plan or contract is settled work, while writing a plan or design from a ticket is open work.'

const EFFORT_INSTRUCTIONS =
  'How much reasoning effort does the work described in `task` need on the model named in `model`? Judge how much is still left to decide, not how long the description is.'

const describeEffort = (key, production) => {
  const effort = EFFORTS[key]
  if (!effort) return production
  return production.endsWith("(the model's default)") ? `${effort} This is the model's default.` : effort
}

const describeTier = (key, production) => TIERS[key] ?? TIERS[/^tier (high|medium|low):/.exec(production)?.[1]] ?? production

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
