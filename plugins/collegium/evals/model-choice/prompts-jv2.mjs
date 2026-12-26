// Model-choice questions worded for jev-1.16.0. Option keys and their order are production's.
import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// The model id and effort list are left out: a model name can pull the choice by itself.
// Medium names what the agent follows, because a clearly stated goal is not yet a made decision.
const TIER_OPTIONS = {
  high: 'The agent has to reach the conclusions or decisions itself: turning a ticket or requirements into a plan, building something whose design is still open, designing a solution or comparing approaches, judging whether a design or decision is sound, finding the cause of a fault, looking for problems with no rules supplied, or checking a change for only one demanding kind of problem, even when rules for it are supplied. A shallow answer would still look like a finished job.',
  medium:
    'The solution is already designed, the review rules are already supplied, or the questions are purely factual: building what a finished plan, design, specification or contract lays out; reviewing a whole change against a supplied table of rules; or answering stated factual questions, each from a source that states the answer.',
  low: 'Small, mechanical work with one obvious way to do it, where a mistake shows at once: a simple edit, a rename, a lookup or running a given command.',
}

const TIER_INSTRUCTIONS =
  'How much of the judgement behind a correct result does `task` leave to the coding agent? A task can say clearly what is wanted and still leave the hard thinking to the agent. When `task` mixes kinds of work, judge the hardest one. When it is unclear whether the solution is already designed, treat it as open. Judge the work, not how long `task` is.'

const EFFORT_OPTIONS = {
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

const EFFORT_INSTRUCTIONS = 'How much reasoning does the work in `task` need? Judge the work itself, not how long `task` is.'

const TIER_PREFIX = /^tier (high|medium|low): /

export const { apply, restoreAnswers } = promptVersion({
  questions: (key, question, input) => ('model' in input ? effortQuestion(question) : tierQuestion(question)),
})

function effortQuestion(question) {
  const options = reworded(question.options, (effort) => EFFORT_OPTIONS[effort])
  return { ...question, instructions: EFFORT_INSTRUCTIONS, options }
}

// A bare model id says nothing the new question could be answered from, so one in the list keeps production's question.
function tierQuestion(question) {
  const isTiered = Object.entries(question.options).every(([key, text]) => tierOf(key, text))
  if (!isTiered) return question

  const options = reworded(question.options, (key, text) => TIER_OPTIONS[tierOf(key, text)])
  return { ...question, instructions: TIER_INSTRUCTIONS, options }
}

function tierOf(key, text) {
  return text.match(TIER_PREFIX)?.[1] ?? (Object.hasOwn(TIER_OPTIONS, key) ? key : undefined)
}

function reworded(options, wording) {
  return Object.fromEntries(Object.entries(options).map(([key, text]) => [key, wording(key, text) ?? text]))
}
