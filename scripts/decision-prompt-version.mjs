// A version of a decision model's questions that an eval can ask in place of the production ones. Keys stay, so the
// plugin's own policy code reads the answers; a question asked in the opposite direction is listed in `flipped` and
// its answer is turned back before the policy sees it.
//
// `questions` maps a production key to its new wording, or is a function (key, question, input) returning it; a key
// without a new wording is asked as in production. `input` may drop fields the questions do not need.
export function promptVersion({ questions, flipped = [], input = (state) => state }) {
  const reword = typeof questions === 'function' ? questions : (key) => questions[key]

  return {
    gd2: (request) => ({
      input: input(request.input),
      questions: Object.fromEntries(
        Object.entries(request.questions).map(([key, question]) => [key, reword(key, question, request.input) ?? question]),
      ),
    }),
    restoreAnswers: (answers) =>
      Object.fromEntries(Object.entries(answers).map(([key, answer]) => [key, flipped.includes(key) ? opposite(answer) : answer])),
  }
}

const PRODUCTION = { gd2: (request) => request, restoreAnswers: (answers) => answers }

// `load` imports the suite's own version file. Jev's wording stays as measured, so only Gemini can be asked another one.
export async function loadPrompts({ prompts, backend }, load) {
  if (!['current', 'gd2'].includes(prompts)) throw new Error('--prompts must be current or gd2')
  if (prompts === 'current') return PRODUCTION
  if (backend !== 'gemini') throw new Error('--prompts gd2 needs --backend gemini')
  return load()
}

function opposite(answer) {
  return answer.type === 'binary' ? { ...answer, p: 1 - answer.p } : { ...answer, noul: 1 - answer.noul }
}

export const binary = (instructions, yes, no) => ({ type: 'binary', instructions, criteria: { yes, no } })
