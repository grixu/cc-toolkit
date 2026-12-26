import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Written for gemini-decision-2 from the dev error analysis. appearance_changed and no_behavior_change keep the
// production wording.
export const { apply, restoreAnswers } = promptVersion({
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  questions: {
    endpoint_response_changed: binary(
      'Does `diff` change what an HTTP or RPC endpoint returns to its caller?',
      'Its status, body, fields, error codes or headers change, or which callers it allows. A new endpoint, route or RPC method counts.',
      'Every endpoint answers each request as before, or `diff` touches no code an endpoint runs.',
    ),
    ui_flow_changed: binary(
      'Does `diff` add or change a flow a user goes through in the UI, or how the UI responds to their input?',
      'A new or changed sequence of clicks, typing, navigation or form steps, or a new loading or error state a user reaches.',
      'Only layout, styling or text changes; only who may open a page changes; or the code in `diff` drives no user interface.',
    ),
    command_output_changed: binary(
      'Would a reviewer see this change by running something in a terminal?',
      'Running a command, script, migration, infrastructure plan, template render or job shows the difference in what it prints, logs or does.',
      'The difference shows only in a browser or an HTTP response, or nothing started from a terminal would show it.',
    ),
  },
})
