import { drawBars, shortenedLabels } from './lib/bars.mjs'
import { FigureError } from './lib/core.mjs'
import { runSkill } from './lib/adapter.mjs'
import { drawFlow } from './lib/flow.mjs'
import { drawLine } from './lib/line.mjs'
import { sanitize } from './lib/sanitize.mjs'
import { drawTable } from './lib/table.mjs'
import { validateSpec } from './lib/validate.mjs'

export { FigureError, sanitize }

const PREFIX_PATTERN = /^[a-z][a-z0-9-]*$/
const DRAWERS = { hbar: drawBars, 'grouped-bar': drawBars, line: drawLine, flow: drawFlow, 'compare-table': drawTable }

// errors: the figure cannot be drawn. warnings: it is drawn, with a cosmetic compromise.
export function validate(spec) {
  const errors = validateSpec(spec)
  const warnings = errors.length === 0 && DRAWERS[spec.kind] === drawBars ? shortenedLabels(spec) : []
  if (errors.length === 0) {
    try {
      draw(spec, 'fig-check')
    } catch (error) {
      if (!(error instanceof FigureError)) throw error
      errors.push(error.toEntry())
    }
  }
  return { ok: errors.length === 0, errors, warnings }
}

export function render(spec, { idPrefix } = {}) {
  const prefix = idPrefix ?? 'fig-' + (spec && spec.id)
  refuseInvalid(validate(spec).errors)
  return draw(spec, prefix)
}

// Only the spec's shape is checked before the skill: the generator's own text-fit limits must not cost the skill's drawing.
export async function renderWithSkill(spec, { skill, runner, idPrefix, timeoutMs } = {}) {
  const prefix = idPrefix ?? 'fig-' + (spec && spec.id)
  if (spec.kind !== 'flow' || !skill || typeof runner !== 'function') return { html: render(spec, { idPrefix: prefix }), via: 'ootb', fallback: null }
  refuseInvalid(validateSpec(spec))

  const outcome = await runSkill({ spec, skill, runner, prefix, timeoutMs, describe: describeFlow })
  if (outcome.svg) return { html: outcome.svg, via: 'skill', fallback: null }
  return { html: render(spec, { idPrefix: prefix }), via: 'ootb', fallback: { skill, code: outcome.failure.code, message: outcome.failure.message } }
}

function refuseInvalid(errors) {
  if (!errors.length) return
  const [first] = errors
  throw Object.assign(new FigureError('spec/invalid', 'invalid figure spec: ' + first.path + ' ' + first.message, { path: first.path, hint: first.hint }), { errors })
}

function draw(spec, prefix) {
  if (!PREFIX_PATTERN.test(prefix)) throw new FigureError('spec/id-prefix', 'idPrefix "' + prefix + '" is not a lowercase slug', { hint: 'use letters, digits and "-", starting with a letter' })
  return DRAWERS[spec.kind](spec, prefix)
}

function describeFlow(spec) {
  return 'Flow diagram, left to right: ' + spec.nodes.map((node) => node.label).join(' → ') + '.'
}
