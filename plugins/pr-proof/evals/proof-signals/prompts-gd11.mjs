import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { endpointQuestion } from './prompts-gd6.mjs'
import { uiFlowQuestion } from './prompts-gd9.mjs'

// gd9 with production's appearance question extended only to pages that backend code or a library renders.
export const { apply, restoreAnswers } = promptVersion({
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  questions: {
    appearance_changed: binary(
      '`diff` changes how a screen looks to a user, such as layout, styling or visible text.',
      'A screen looks different to a user. A page this project serves to a browser counts even when backend code or a library renders it, such as an API docs UI like Swagger, a server-rendered page or an admin page, including when that page is now shown or refused (401, 403 or a login wall) to some users.',
      'No screen or page a browser shows looks different. A JSON API response is not a screen.',
    ),
    ui_flow_changed: uiFlowQuestion,
    endpoint_response_changed: endpointQuestion,
  },
})
