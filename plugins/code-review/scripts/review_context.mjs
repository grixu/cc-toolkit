// What the scripts that work on a review's context directory share.
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

// They ride the lens-file channel but read the change through their own harness.
export const EXTERNAL_REVIEWS = ['codex', 'omp']

export function contextArgument() {
  return requiredArgument('context')
}

export function optionalArgument(name) {
  return parsed()[name]
}

export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    fail(`cannot read ${path}: ${error.message}`)
  }
}

function requiredArgument(name) {
  return parsed()[name] ?? fail(`--${name} is required`)
}

function parsed() {
  try {
    return parseArgs({ options: { context: { type: 'string' }, lens: { type: 'string' } } }).values
  } catch (error) {
    fail(error.message)
  }
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
