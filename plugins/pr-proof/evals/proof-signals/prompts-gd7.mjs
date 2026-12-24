import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { endpointQuestion } from './prompts-gd6.mjs'

// gd6 with no_behavior_change asked affirmatively and turned back with 1 - p, as Google advises over negated questions.
export const { apply, restoreAnswers } = promptVersion({
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  flipped: ['no_behavior_change'],
  questions: {
    endpoint_response_changed: endpointQuestion,
    no_behavior_change: binary(
      'Does `diff` change what the program does when it runs?',
      'Some input, user action, request or run now gives a different result.',
      'What the program does is unchanged, as with documentation, comments, agent instructions, version bumps, CI or GitHub Actions workflows, deployment or infrastructure configuration applied to a remote environment, removal of unreachable code or refactors that keep behaviour.',
    ),
  },
})
