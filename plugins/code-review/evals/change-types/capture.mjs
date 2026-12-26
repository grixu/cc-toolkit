// A host fetch for change-types evals that records, per file, what production sent and what came back: the request
// body's hash (to match against classifyChange), the fetch time without the limiter queue, the answering model and
// the unrounded p of every question.
import crypto from 'node:crypto'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { CHANGE_VARIANTS } from '../../hooks/change-types.ts'

export const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')

export function recordingFetch(log) {
  return async (url, init) => {
    const started = performance.now()
    const res = await fetch(url, init)
    const text = await res.text()
    const fetchMs = Math.round(performance.now() - started)
    log.push({ ...describe(url, init.body, res.ok ? text : null), requestSha256: sha256(init.body), status: res.status, fetchMs })
    return { ok: res.ok, status: res.status, headers: Object.fromEntries(res.headers), text }
  }
}

function describe(url, body, text) {
  const sent = JSON.parse(body)
  const backend = String(url).includes('generativelanguage') ? 'gemini' : 'typesafe'
  const input = backend === 'gemini' ? JSON.parse(sent.input) : sent.state
  const entry = { backend, path: input.path, asked: Object.keys(sent.questions), requestedModel: sent.model }
  if (text === null) return entry
  const data = JSON.parse(text)
  const flipped = new Set(CHANGE_VARIANTS[backend]?.flipped ?? [])
  const p = Object.fromEntries(
    Object.entries(data.answers ?? {})
      .filter(([, a]) => Number.isFinite(a?.noul))
      .map(([key, a]) => [key, flipped.has(key) ? 1 - a.noul : a.noul]),
  )
  return { ...entry, model: typeof data.model === 'string' ? data.model : sent.model, p }
}

// `current` keeps production's wording for the backend and `shared` drops its variant, as asked before the backend
// wordings shipped. Any other version is this suite's prompts-<version>.mjs: gd<n> is written for Gemini and jv<n> for
// Jev, so a wording tuned on one model never reaches the other. Its `variant` goes where production keeps its own.
export async function useVariant(version, backend, here = import.meta.dirname) {
  if (version === 'current') return
  if (version === 'shared') return void delete CHANGE_VARIANTS[backend]
  const family = version.match(/^(gd|jv)\d+$/)?.[1]
  if (!family) throw new Error('--prompts must be current, shared, gd<n> (Gemini) or jv<n> (Jev)')
  const needed = family === 'gd' ? 'gemini' : 'typesafe'
  if (backend !== needed) throw new Error(`--prompts ${version} needs --backend ${needed}`)
  const { variant } = await import(pathToFileURL(path.join(here, `prompts-${version}.mjs`)).href)
  CHANGE_VARIANTS[backend] = variant
}
