import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { endpointQuestion } from './prompts-gd6.mjs'

// gd6 plus gd8's ui_flow_changed, the one question gd8 improved on dev.
export const uiFlowQuestion = binary(
  'Does `diff` change what happens while a user works in this project\'s UI?',
  'What they can choose, submit or open changes, or how the screen responds: a new or removed option, form, step, dialog or page; or behaviour while scrolling, hovering or animating. Server code counts when it changes which options, steps or pages the UI offers.',
  'Only a static look or wording that one screenshot shows in full changes; or someone using the UI would notice no difference, as with tests, documentation, infrastructure or background processing.',
)

export const { apply, restoreAnswers } = promptVersion({
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  questions: {
    ui_flow_changed: uiFlowQuestion,
    endpoint_response_changed: endpointQuestion,
  },
})
