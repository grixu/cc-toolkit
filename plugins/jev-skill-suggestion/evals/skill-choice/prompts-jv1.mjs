// Written for TypeSafe's jev-1.16.0: `fits` asks for the job a skill does, so that a shared topic scores low, and the gate
// asks three positive questions about `request`. The `which` rankings are production's.
import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

export const { apply, restoreAnswers } = promptVersion({
  questions: (key, question) => (key.startsWith(FITS_PREFIX) ? fits(key, question) : GATE[key]),
  flipped: ['gate::prose_suffices'],
})

const DESCRIPTION_MARKER = 'It is described as: '
const FITS_PREFIX = 'fits::'

const GATE = {
  'gate::acts_on_user_system': noul('Does `request` ask the assistant to create, change or run something, not only to answer in words?'),
  'gate::would_follow_documented_procedure': noul('Does `request` ask for a job that is done by running a fixed series of steps or commands?'),
  // Asked in the opposite direction to production's `prose_suffices`, hence flipped below.
  'gate::prose_suffices': noul('Does `request` name a skill, slash command, template or method for the assistant to follow?'),
}

function fits(key, question) {
  const skill = key.slice(FITS_PREFIX.length)
  const description = descriptionIn(question.instructions)

  return noul(
    `The skill '${skill}' is described as: ${description}\nIs the job this skill does one that \`request\` asks to have done?`,
    '`request` names or invokes this skill, or asks for the job its description says it does, either as the whole request or as one of its steps.',
    'The skill shares a subject, product or tool with `request`, or would help with a side detail, but the job it does is not one that `request` asks for.',
  )
}

function descriptionIn(instructions) {
  const start = instructions.indexOf(DESCRIPTION_MARKER)
  if (start === -1) throw new Error(`production's fits question no longer holds "${DESCRIPTION_MARKER}"`)

  return instructions.slice(start + DESCRIPTION_MARKER.length)
}

// The TypeSafe API names the two criteria `true` and `false`, and this suite sends questions to it as written.
function noul(instructions, yes, no) {
  return { type: 'noul', instructions, ...(yes ? { criteria: { true: yes, false: no } } : {}) }
}
