import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { endpointQuestion } from './prompts-gd6.mjs'

// gd6 with the screen, flow and terminal questions reworded. A screen can change through server code alone, and
// which tests pass is not something a reviewer is shown as proof.
export const { apply, restoreAnswers } = promptVersion({
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  questions: {
    appearance_changed: binary(
      'Does `diff` change what a user of this project sees on a screen?',
      'A screen shows different layout, styling, icons or text, or an element or page appears, disappears or becomes hidden from some users, as soon as it loads, so one screenshot shows the whole difference. This counts when the code that causes it runs on the server.',
      'Every screen looks as before; the difference appears only after hovering, opening something or scrolling; the changed text is only in documentation, diagrams, generated client types or logs; or a server change that changes no screen.',
    ),
    ui_flow_changed: binary(
      'Does `diff` change what happens while a user works in this project\'s UI?',
      'What they can choose, submit or open changes, or how the screen responds: a new or removed option, form, step, dialog or page; or behaviour while scrolling, hovering or animating. Server code counts when it changes which options, steps or pages the UI offers.',
      'Only a static look or wording that one screenshot shows in full changes; or someone using the UI would notice no difference, as with tests, documentation, infrastructure or background processing.',
    ),
    endpoint_response_changed: endpointQuestion,
    command_output_changed: binary(
      'Does `diff` change what a command a developer runs by hand on their own machine prints or does?',
      'A CLI, script, generator, build tool, test runner configuration, local dev-server start or a database migration a developer runs locally shows a different output or result in a terminal.',
      'The only difference in a terminal is which tests run or pass; or `diff` changes only CI workflows, Terraform plans or other infrastructure and deployment configuration applied to a remote environment, prose instructions for AI agents, documentation, or application code that runs when a request or message arrives.',
    ),
  },
})
