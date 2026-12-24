#!/usr/bin/env node
// Sends each recorded prompt through both of production's requests: the ranking with its gate, then the shortlist.
//
//   node plugins/jev-skill-suggestion/evals/skill-choice/run.mjs --dry-run
//   node plugins/jev-skill-suggestion/evals/skill-choice/run.mjs --backend gemini --model gemini-decision-2 --prompts gd2 --tag gd2
import * as client from '../../hooks/decision.ts'
import { DEFAULT_MODEL, detailOf, endpoint, modelInvocable, ranksCatalog, readRerank, readWide, requestBody, requestHeaders, rerankQuestions, restoreIds, shortlistOf, wideQuestions } from '../../hooks/policy.ts'
import { gemini } from '../../hooks/providers/gemini.ts'
import { typesafe } from '../../hooks/providers/typesafe.ts'
import { runSuite } from '../../../../scripts/decision-eval.mjs'
import { catalogues } from './cases.mjs'

const SHORTLIST = 3
const EXCERPT_CHARS = 700
const RANKING_KEPT = 10

// This plugin writes its own wire format, so its body and id mapping replace the shared adapter's.
const inPolicyFormat = (adapter, name) => (key, options) => {
  const provider = adapter(key, { model: options.model ?? DEFAULT_MODEL[name] })
  return {
    ...provider,
    encode: ({ input, questions }) => ({
      url: endpoint(name, ''),
      init: { method: 'POST', headers: requestHeaders(name, key, provider.model), body: withInput(name, requestBody(name, input.request, questions, provider.model), input) },
    }),
    decode: ({ questions }, res) => {
      const { model, usage, answers } = JSON.parse(restoreIds(name, res.text, questions))
      return { model: typeof model === 'string' ? model : provider.model, ...(usage ? { usage } : {}), answers }
    },
  }
}

// requestBody always writes production's state, while another prompt version may drop a field of it.
function withInput(name, body, input) {
  const parsed = JSON.parse(body)
  return JSON.stringify(name === 'gemini' ? { ...parsed, input: JSON.stringify(input) } : { ...parsed, state: input })
}

export async function askCase(c, ask, { backend, dataDir }) {
  const skills = cachedCatalogues(dataDir)(c.catalog)
  if (!ranksCatalog(backend, skills.length)) throw new Error(`${skills.length} skills are outside the backend's range; production asks the built-in classifier`)
  const input = { request: c.prompt, recent_context: '' }

  const wide = readWide(JSON.stringify({ answers: await ask({ input, questions: wideQuestions(backend, skills) }) }), backend)
  const shortlist = shortlistOf(wide, skills, SHORTLIST)
  const candidates = shortlist.filter((s) => modelInvocable(s.markdown)).map((s) => ({ name: s.name, description: s.description, detail: detailOf(s, s.markdown, EXCERPT_CHARS) }))
  // Asked even when the gate would stop production, so the gate's cutoff can be moved afterwards.
  const second = candidates.length ? await ask({ input, questions: rerankQuestions(backend, candidates) }) : null
  return {
    wide: { ...wide, ranked: wide.ranked.slice(0, RANKING_KEPT) },
    rerank: second && readRerank(JSON.stringify({ answers: second }), candidates.length === 1 ? candidates[0].name : undefined),
    candidates: candidates.map((s) => s.name),
  }
}

let loaded
const cachedCatalogues = (dataDir) => (loaded ??= catalogues(dataDir))

if (process.argv[1] === import.meta.filename)
  await runSuite({
    suite: 'skill-choice',
    here: import.meta.dirname,
    providers: { gemini: inPolicyFormat(gemini, 'gemini'), typesafe: inPolicyFormat(typesafe, 'typesafe') },
    client,
    askCase,
  })
