import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

export const { apply, restoreAnswers } = promptVersion({
  flipped: ['no_behavior_change'],
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  questions: {
    appearance_changed: binary(
      'Does `diff` change how a screen looks to a user?',
      'A still image of some screen would differ before and after: its layout, styling, icons or visible text.',
      'Every screen looks the same at rest, or the code in `diff` renders no screen.',
    ),
    ui_flow_changed: binary(
      'Does `diff` change what a user does across steps in the UI, or how the UI responds to their input?',
      'A click, typing, navigation, form step, loading or error state now leads to something different.',
      'Only layout, styling or text changes, or the code in `diff` drives no user interface.',
    ),
    endpoint_response_changed: binary(
      'Does `diff` change what an HTTP or RPC endpoint returns to its caller?',
      'Its status, body, fields, error codes or headers change, or which callers it allows.',
      'Every endpoint answers each request as before, or `diff` touches no code an endpoint runs.',
    ),
    command_output_changed: binary(
      'Does `diff` change what something started from a terminal prints, logs or does?',
      'A command, script, migration, job, build or test run behaves differently, including through the configuration or environment it reads.',
      'The changed code only serves HTTP requests or renders a UI, or every command does what it did before.',
    ),
    no_behavior_change: binary(
      'Does the change in `diff` alter what the program does?',
      'Some input, user action, request or run now gives a different result.',
      'Only documentation, comments, agent instructions, version numbers or unreachable code change, or a refactor keeps behaviour as it was.',
    ),
  },
})
