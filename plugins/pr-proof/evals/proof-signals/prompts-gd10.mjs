import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { endpointQuestion } from './prompts-gd6.mjs'
import { uiFlowQuestion } from './prompts-gd9.mjs'

// gd9 with appearance_changed also counting pages that backend code or a library renders: the owner wants a screenshot
// of those, though no frontend file changes.
export const { apply, restoreAnswers } = promptVersion({
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  questions: {
    appearance_changed: binary(
      'Does `diff` change how a screen looks to a user, including any page this project serves to a browser, in a way one still image of it shows in full?',
      'A screen shows different layout, styling or visible text as soon as it loads. A page rendered by backend code or a library counts, such as an API docs UI like Swagger, a server-rendered page or an admin page, including when that page is now shown or refused (401, 403 or a login wall) to some users.',
      'Every page a browser loads looks as before; the difference appears only after an interaction, such as hovering, opening something or scrolling; or `diff` changes only documentation, diagrams, messages sent outside the app or backend code with no page a browser loads. A JSON API response is not a screen.',
    ),
    ui_flow_changed: uiFlowQuestion,
    endpoint_response_changed: endpointQuestion,
  },
})
