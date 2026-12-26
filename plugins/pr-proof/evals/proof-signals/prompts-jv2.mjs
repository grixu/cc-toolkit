import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { questions as jv1 } from './prompts-jv1.mjs'

// Written for TypeSafe jev-1.16.0: jv1 with locality moved out of no_behavior_change into its own question.
const questions = {
  ...jv1,
  no_behavior_change: binary(
    'Does `diff` change what the program does when it runs?',
    'Code that runs now behaves differently: what it shows, returns, prints, sends or stores changes.',
    'Docs, comments, agent instructions or skills, tests alone, the project\'s own version number, or refactors that keep behaviour.',
  ),
}

const added = {
  effect_shown_locally: binary(
    'Can a reviewer see the effect of `diff` by running the project on their own machine and looking at a screen, an API response or terminal output?',
    'The changed code runs in the locally started app, server or CLI, and its result differs on screen, in a response or in printed output.',
    'The effect lands in a CI or GitHub Actions run, a Slack or email message, or a deployed or cloud environment; or `diff` holds docs and agent instructions read by people or agents.',
  ),
}

export const { apply, restoreAnswers } = promptVersion({ questions, added, flipped: ['no_behavior_change'] })
