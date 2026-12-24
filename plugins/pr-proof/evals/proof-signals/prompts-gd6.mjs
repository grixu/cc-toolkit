import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// The owner counts as api proof any backend behaviour that a request and its response can show, not only what this
// project's endpoints return.
export const endpointQuestion = binary(
  'Does `diff` change backend behaviour, in code that runs inside this project\'s server, workers or jobs: what its own endpoints do, the calls it makes to external APIs, or what its workers and background jobs do?',
  'An endpoint of this project returns a different status, body, fields, error codes or headers, or allows different callers; or the backend starts, stops or changes a call to an external API; or a background worker or job does something different, including what it does or reports when processing an item fails.',
  'The backend behaves as before; request-serving code changes only log wording, metrics, tracing or comments; or `diff` changes only tests, generated client types, API docs, frontend code or CI workflows.',
)

export const { apply, restoreAnswers } = promptVersion({
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  questions: { endpoint_response_changed: endpointQuestion },
})
