// A version of a decision model's questions that an eval can ask in place of the production ones. Keys stay, so the
// plugin's own policy code reads the answers; a question asked in the opposite direction is listed in `flipped` and
// its answer is turned back before the policy sees it.
//
// `questions` maps a production key to its new wording, or is a function (key, question, input) returning it; a key
// without a new wording is asked as in production. `input` may drop fields the questions do not need. `added` asks
// questions production does not have yet, so an arm can measure one before the policy reads it.
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export function promptVersion({ questions = {}, added = {}, flipped = [], input = (state) => state }) {
  const reword = typeof questions === 'function' ? questions : (key) => questions[key]

  return {
    apply: (request) => ({
      input: input(request.input),
      questions: {
        ...Object.fromEntries(
          Object.entries(request.questions).map(([key, question]) => [key, reword(key, question, request.input) ?? question]),
        ),
        ...added,
      },
    }),
    restoreAnswers: (answers) =>
      Object.fromEntries(Object.entries(answers).map(([key, answer]) => [key, flipped.includes(key) ? opposite(answer) : answer])),
  }
}

const PRODUCTION = { apply: (request) => request, restoreAnswers: (answers) => answers }

// A version other than `current` is the suite's own `prompts-<version>.mjs` in `here`: gd<n> is written for Gemini and
// jv<n> for Jev, so a wording tuned on one model never reaches the other.
export async function loadPrompts({ prompts, backend }, here) {
  if (prompts === 'current') return PRODUCTION
  const family = prompts.match(/^(gd|jv)\d+$/)?.[1]
  if (!family) throw new Error('--prompts must be current, gd<n> (Gemini) or jv<n> (Jev)')
  const needed = family === 'gd' ? 'gemini' : 'typesafe'
  if (backend !== needed) throw new Error(`--prompts ${prompts} needs --backend ${needed}`)
  return import(pathToFileURL(path.join(here, `prompts-${prompts}.mjs`)).href)
}

function opposite(answer) {
  return answer.type === 'binary' ? { ...answer, p: 1 - answer.p } : { ...answer, noul: 1 - answer.noul }
}

export const binary = (instructions, yes, no) => ({ type: 'binary', instructions, criteria: { yes, no } })
