// jv1's no-criteria control for jev-1.16.0: the same questions, with `fits` asked by its instruction alone.
// The `which` rankings are production's.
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

  return noul(`The skill '${skill}' is described as: ${description}\nIs the job this skill does one that \`request\` asks to have done?`)
}

function descriptionIn(instructions) {
  const start = instructions.indexOf(DESCRIPTION_MARKER)
  if (start === -1) throw new Error(`production's fits question no longer holds "${DESCRIPTION_MARKER}"`)

  return instructions.slice(start + DESCRIPTION_MARKER.length)
}

function noul(instructions) {
  return { type: 'noul', instructions }
}
