import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

const FITS = 'fits::'
const DESCRIBED_AS = 'It is described as: '

const noul = (instructions, yes, no) => ({ type: 'noul', instructions, criteria: { true_description: yes, false_description: no } })

const GATES = {
  'gate::acts_on_user_system': noul(
    'Does `request` ask the assistant to act on the user\'s files, accounts, devices or online services?',
    'Completing it creates, changes, runs, sends or looks up something in the user\'s own environment.',
    'It asks only for an explanation, an opinion or advice.',
  ),
  'gate::would_follow_documented_procedure': noul(
    'Would a careful expert follow a specific documented procedure or set of commands to handle `request`?',
    'It is a kind of task with set steps, a required format or tool-specific commands.',
    'General understanding is enough to handle it well.',
  ),
  'gate::prose_suffices': noul(
    'Does fully satisfying `request` take tools, documentation or access to the user\'s files or accounts?',
    'An answer written from general knowledge alone would leave part of it undone.',
    'A knowledgeable generalist could fully satisfy it with a written answer.',
  ),
}

const WIDE_RANKING = 'Which skill is the best one to load for what `request` asks? Match what the skill does to the task, rather than shared words.'
const RERANK = 'Which skill does the specific thing `request` asks for? Judge by what each one does, rather than by its name.'

function fits(key, { instructions }) {
  const at = instructions.indexOf(DESCRIBED_AS)
  if (at < 0) throw new Error(`the production wording of ${key} changed; update this prompt version`)
  const description = instructions.slice(at + DESCRIBED_AS.length)
  return noul(
    `Does the skill '${key.slice(FITS.length)}' do the specific thing \`request\` asks for? The skill: ${description}`,
    'The main task in the request is what the skill is made for.',
    'The skill covers a neighbouring topic, a different step or only a side detail of the request.',
  )
}

export const { apply, restoreAnswers } = promptVersion({
  flipped: ['gate::prose_suffices'],
  // Production sends `recent_context` empty, so it tells the model nothing.
  input: ({ recent_context: _empty, ...state }) => state,
  questions: (key, question) => {
    if (key.startsWith(FITS)) return fits(key, question)
    if (key === 'which') return { ...question, instructions: question.instructions.startsWith('Exactly one') ? RERANK : WIDE_RANKING }
    return GATES[key]
  },
})
