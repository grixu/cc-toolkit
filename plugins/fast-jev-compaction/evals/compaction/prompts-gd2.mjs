import { binary } from '../../../../scripts/decision-prompt-version.mjs'

const CALL = /^Tool call (\S+) \(([^)]+)\) should stay/
const RESULT = /^The full output of tool call (\S+) \(([^,]+), (\d+) chars\) should stay/
const ONLY_SOURCE = 'only_source_'

const callNeeded = (id, tool) =>
  binary(
    `Does the assistant still need to know that it made tool call ${id} (${tool}), and with what input, for its next steps toward \`goal\`?`,
    'The call records something the next steps build on: a change it made, a place it already checked, an approach it tried or a decision it led to.',
    'The next steps go the same way without it: the call was a detour, was repeated later, or belongs to work that is finished.',
  )

const outputNeeded = (id, tool) =>
  binary(
    `Does the assistant still need the exact contents of the output of tool call ${id} (${tool}) for its next steps toward \`goal\`?`,
    'The next steps quote, edit, compare or check against that text, or rely on details written only there.',
    'Its conclusion is already in later messages, a newer output replaced it, or the next steps concern something else.',
  )

const outputIrreplaceable = (id, tool) =>
  binary(
    `Is the recorded output of tool call ${id} (${tool}) the only practical source of its contents?`,
    'It shows a moment that has passed, such as a failure, a log, a live page or a file that changed since, or running it again would be slow, costly or change something.',
    'Running the same call again would quickly give the same contents, as with reading or searching files that stayed the same.',
  )

// Production asks in one question whether an output is needed and cannot be fetched again; here each is its own question.
export function apply({ input, questions }) {
  return { input, questions: Object.fromEntries(Object.entries(questions).flatMap(([key, question]) => reworded(key, question))) }
}

function reworded(key, { instructions }) {
  const call = CALL.exec(instructions)
  if (call) return [[key, callNeeded(call[1], call[2])]]

  const result = RESULT.exec(instructions)
  if (!result) throw new Error(`the production wording of ${key} changed; update this prompt version`)
  return [
    [key, outputNeeded(result[1], result[2])],
    [ONLY_SOURCE + key, outputIrreplaceable(result[1], result[2])],
  ]
}

// An output stays only when both hold, so the less likely of the two stands for the production question. A missing
// half leaves the answer out, so the caller's check for missing answers catches it.
export function restoreAnswers(answers) {
  const restored = {}
  for (const [key, answer] of Object.entries(answers)) {
    if (key.startsWith(ONLY_SOURCE)) continue
    if (!key.startsWith('result_')) {
      restored[key] = answer
      continue
    }
    const source = answers[ONLY_SOURCE + key]
    if (source) restored[key] = { ...answer, p: Math.min(answer.p, source.p) }
  }
  return restored
}
