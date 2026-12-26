import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { questions as jv1 } from './prompts-jv1.mjs'

// For TypeSafe jev-1.16.0: jv1's screen, flow and endpoint wordings; terminal and no_behavior_change stay as production
// asks them, since jv1's versions of those ranked worse on dev. Composed from round 1 answers, so its dev score is in-sample.
const { appearance_changed, ui_flow_changed, endpoint_response_changed } = jv1

export const { apply, restoreAnswers } = promptVersion({ questions: { appearance_changed, ui_flow_changed, endpoint_response_changed } })
