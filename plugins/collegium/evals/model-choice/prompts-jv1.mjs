// Model-choice questions worded for jev-1.16.0. Option keys and their order are production's.
import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// The model id and effort list are left out: a model name can pull the choice by itself.
const TIER_OPTIONS = {
  high: 'The approach is still open and the agent has to work it out: turning a ticket or requirements into a plan, designing or weighing architectures, judging whether a plan or design is right, looking for problems nobody has pointed at with no list or rules to check against, or making a judgement that no given rule or source can confirm, so a mistake would go unnoticed.',
  medium:
    'What to do is already settled, by the task itself or by a plan, contract or list of rules it points to, and the agent carries it out: building what is described, checking a whole change against written rules, or answering a specific question from sources.',
  low: 'Small, mechanical work with one obvious way to do it and a result that is easy to check, such as a simple edit, a lookup or running a given command.',
}

const TIER_INSTRUCTIONS =
  'What kind of work does `task` ask a coding agent to do? Judge the work itself, not how long `task` is or how many parts it has.'

const EFFORT_OPTIONS = {
  none: 'A fixed action that needs no reasoning, such as running a given command.',
  minimal: 'A trivial edit or lookup that is spelled out exactly.',
  low: 'Small, mechanical work with one obvious way to do it.',
  medium:
    'Work that is already settled by the task or by what it points to: following a plan or contract, researching a bounded question, or checking against written rules, even when it is long.',
  high: 'Work where the approach is still open: planning, designing, or tracking down a fault or cause nobody has identified.',
  xhigh: 'Open design or investigation with many interacting constraints held together, where a mistake is costly and hard to notice.',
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
