import { FigureError } from './core.mjs'
import { sanitize } from './sanitize.mjs'

const DEFAULT_TIMEOUT_MS = 120000
const ATTEMPTS = 2
const VIEW_BOX = /^<svg\b[^>]*\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/

export async function runSkill({ spec, skill, runner, prefix, describe, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  let firstFailure = null
  let repair = null
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const output = await withTimeout(runner({ skill, spec, repair }), timeoutMs)
      return { svg: acceptSvg(output, { prefix, title: spec.title, description: describe(spec) }), attempts: attempt }
    } catch (error) {
      const failure = toFigureError(error)
      firstFailure ??= failure
      repair = { code: failure.code, message: failure.message, hint: failure.hint }
    }
  }
  return { failure: firstFailure, attempts: ATTEMPTS }
}

function acceptSvg(output, { prefix, title, description }) {
  if (typeof output !== 'string') throw new FigureError('skill/not-svg', 'the skill returned something other than text', { hint: 'return one SVG document as a string' })
  const svg = sanitize(output, { idPrefix: prefix, accessible: { title, description } })
  const box = VIEW_BOX.exec(svg)
  if (!box || !(Number(box[1]) > 0) || !(Number(box[2]) > 0)) {
    throw new FigureError('svg/no-viewbox', 'the root <svg> has no usable viewBox', { hint: 'set viewBox="0 0 <width> <height>" so the figure scales' })
  }
  return svg
}

function withTimeout(promise, timeoutMs) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new FigureError('skill/timeout', 'the skill did not answer within ' + timeoutMs + ' ms', { hint: 'simplify the diagram or raise the timeout' })), timeoutMs)
  })
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer))
}

function toFigureError(error) {
  if (error instanceof FigureError) return error
  return new FigureError('skill/runner-failed', 'the skill failed: ' + (error && error.message ? error.message : String(error)), { hint: 'check that the skill is installed and runs headless' })
}
