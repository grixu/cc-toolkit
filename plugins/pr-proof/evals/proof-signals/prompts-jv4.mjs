import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { questions as jv1 } from './prompts-jv1.mjs'

// For TypeSafe jev-1.16.0: jv3 with the endpoint question widened to what api proof means to the owner: any backend
// behaviour a request and its response can show, outbound API calls and background jobs included.
const { appearance_changed, ui_flow_changed } = jv1

const endpoint_response_changed = binary(
  'Does `diff` change what the backend of this project does when it handles a request or runs a background job or worker?',
  'Server-side code behaves differently: what an endpoint accepts, returns or lets a caller do; what the backend sends to an external API or does with its reply; or what a background worker or job does, including how it handles failures.',
  'Only the wording of a log message, a metric name or a comment; generated client types or API docs alone; frontend-only code; command-line or build tooling; tests alone; CI, deployment or infrastructure config.',
)

export const { apply, restoreAnswers } = promptVersion({
  questions: { appearance_changed, ui_flow_changed, endpoint_response_changed },
})
