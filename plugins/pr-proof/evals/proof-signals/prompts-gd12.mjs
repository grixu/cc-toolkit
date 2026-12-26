import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { endpointQuestion } from './prompts-gd6.mjs'
import { uiFlowQuestion } from './prompts-gd9.mjs'

// gd11 with production's terminal question extended to infrastructure-as-code, whose plan a developer runs by hand.
export const { apply, restoreAnswers } = promptVersion({
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  questions: {
    appearance_changed: binary(
      '`diff` changes how a screen looks to a user, such as layout, styling or visible text.',
      'A screen looks different to a user. A page this project serves to a browser counts even when backend code or a library renders it, such as an API docs UI like Swagger, a server-rendered page or an admin page, including when that page is now shown or refused (401, 403 or a login wall) to some users.',
      'No screen or page a browser shows looks different. A JSON API response is not a screen.',
    ),
    command_output_changed: binary(
      '`diff` changes what a command, script, migration, job, build or test run prints, logs or does when started from a terminal, including through the configuration or environment it reads. Code that only serves HTTP requests or renders a UI is not this.',
      'A command, script, migration, job, build or test run prints, logs or does something different. Infrastructure-as-code, such as Terraform, Helm charts or Kubernetes manifests, counts when a developer previews its change by running a plan or diff command in a terminal.',
      'Nothing started from a terminal prints, logs or does anything different; code that only serves HTTP requests or renders a UI; or `diff` changes only CI or GitHub Actions workflow files.',
    ),
    ui_flow_changed: uiFlowQuestion,
    endpoint_response_changed: endpointQuestion,
  },
})
