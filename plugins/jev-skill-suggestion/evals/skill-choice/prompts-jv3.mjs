// Written for jev-1.16.0: jv2's `fits`, with three gate questions that each catch one kind of skill need. The gate is meant to
// be read as the highest of the three oriented answers, not production's mean. The `which` rankings are production's.
import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

export const { apply, restoreAnswers } = promptVersion({
  questions: (key, question) => (key.startsWith(FITS_PREFIX) ? fits(key, question) : GATE[key]),
  flipped: ['gate::prose_suffices'],
})

const DESCRIPTION_MARKER = 'It is described as: '
const FITS_PREFIX = 'fits::'

const GATE = {
  'gate::acts_on_user_system': noul("Does `request` ask the assistant to create, change or run something in the user's files, project or online services?"),
  'gate::would_follow_documented_procedure': noul('Does `request` ask the assistant to write, edit or check a document, prompt or report that exists, or is to be saved, as a file?'),
  // Asked in the opposite direction to production's `prose_suffices`, hence flipped above.
  'gate::prose_suffices': noul('Does `request` name a skill, slash command, template or method for the assistant to use in doing the task?'),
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
