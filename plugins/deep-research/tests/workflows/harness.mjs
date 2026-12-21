import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const WORKFLOWS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'workflows')
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const GLOBALS = ['args', 'agent', 'parallel', 'pipeline', 'phase', 'log', 'budget', 'workflow']

// A workflow script is a module only by its "meta" export; the runtime evaluates the rest as an async function body
// with top-level "return", which is what this reproduces.
export const loadWorkflow = (name) => {
  const source = readFileSync(join(WORKFLOWS_DIR, name), 'utf8').replace(/^export const meta/m, 'const meta')
  return new AsyncFunction(...GLOBALS, source)
}

const missingRequired = (schema, value, path = '$') => {
  if (!schema || value === null || value === undefined) return []
  if (schema.type === 'array' && Array.isArray(value)) return value.flatMap((v, i) => missingRequired(schema.items, v, path + '[' + i + ']'))
  if (typeof value !== 'object' || Array.isArray(value)) return []
  const own = (schema.required || []).filter((k) => !(k in value)).map((k) => path + '.' + k)
  const nested = Object.entries(schema.properties || {}).flatMap(([k, s]) => (k in value ? missingRequired(s, value[k], path + '.' + k) : []))
  return [...own, ...nested]
}

// rules: [[RegExp, reply], ...] — the first rule whose pattern matches the label answers. A reply is a value (null
// simulates an agent that died) or a function (prompt, opts, callIndex). A label no rule matches fails the run, and
// so does a reply missing a key its schema requires. Patterns are regular expressions only: "judge:support:C1" as a
// prefix would also answer for C12.
export const runWorkflow = async (name, args, rules, { tokenTarget = null, spentPerAgent = 0 } = {}) => {
  const calls = []
  const logs = []
  const phases = []
  const unmatched = []
  const schemaErrors = []
  const hits = new Map()
  let spent = 0

  const agent = async (prompt, opts = {}) => {
    const call = { label: opts.label, phase: opts.phase ?? null, model: opts.model ?? null, effort: opts.effort ?? null, agentType: opts.agentType ?? null, prompt, opts }
    calls.push(call)
    const index = rules.findIndex(([pattern]) => pattern.test(opts.label))
    if (index === -1) {
      unmatched.push(opts.label)
      throw new Error('unscripted agent call: ' + opts.label)
    }
    const n = hits.get(index) || 0
    hits.set(index, n + 1)
    spent += spentPerAgent
    const reply = rules[index][1]
    const result = typeof reply === 'function' ? await reply(prompt, opts, n) : reply
    call.result = result
    for (const path of missingRequired(opts.schema, result)) schemaErrors.push(opts.label + ': reply lacks ' + path)
    return structuredClone(result)
  }
  // As the runtime does: a thunk that throws resolves to null and the call itself never rejects.
  const parallel = (thunks) => Promise.all(thunks.map((thunk) => Promise.resolve().then(thunk).catch(() => null)))
  const pipeline = async (steps, initial) => {
    let value = initial
    for (const stage of steps) value = await stage(value)
    return value
  }
  const phase = (title) => phases.push(title)
  const log = (message) => logs.push(message)
  const budget = { total: tokenTarget, spent: () => spent, remaining: () => (tokenTarget ? Math.max(0, tokenTarget - spent) : Infinity) }
  const workflow = () => {
    throw new Error('nested workflows are not scripted')
  }

  const result = await loadWorkflow(name)(args, agent, parallel, pipeline, phase, log, budget, workflow)
  // parallel() swallows a thrown agent call, so an unscripted label is re-raised here, where no script can absorb it.
  if (unmatched.length > 0) throw new Error('unscripted agent call(s): ' + unmatched.join(', '))
  if (schemaErrors.length > 0) throw new Error('scenario replies break their schemas:\n' + schemaErrors.join('\n'))
  return new Run(result, calls, logs, phases)
}

export class Run {
  constructor(result, calls, logs, phases) {
    Object.assign(this, { result, calls, logs, phases })
  }

  get labels() {
    return this.calls.map((call) => call.label)
  }

  call(pattern) {
    const found = this.callsMatching(pattern)
    if (found.length !== 1) throw new Error('expected one call for ' + pattern + ', found ' + found.length + ': ' + this.labels.join(', '))
    return found[0]
  }

  callsMatching(pattern) {
    return this.calls.filter((call) => pattern.test(call.label))
  }

  has(pattern) {
    return this.calls.some((call) => pattern.test(call.label))
  }
}
