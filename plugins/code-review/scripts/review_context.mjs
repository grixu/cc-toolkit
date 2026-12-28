// What the scripts that work on a review's context directory share.
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

// They ride the lens-file channel but read the change through their own harness.
const EXTERNAL_REVIEWS = ['codex', 'omp']

export const RECEIPT_BYTES = 4

const JSON_WIDTH = 160

export function contextArgument() {
  return optionalArgument('context') ?? fail('--context is required')
}

export function optionalArgument(name) {
  return parsed().values[name]
}

export function commandArgument() {
  return parsed().positionals[0]
}

export function commandOperands() {
  return parsed().positionals.slice(1)
}

export function isExternalReview(lens) {
  return EXTERNAL_REVIEWS.includes(lens)
}

export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    fail(`cannot read ${path}: ${error.message}`)
  }
}

// Scanners read scope.json with Read, which cuts long lines and stops after 2,000 of them, so
// neither compact nor one-value-per-line JSON is safe on a large change.
export function writeJson(path, value) {
  writeFileSync(path, renderJson(value) + '\n')
}

function renderJson(value, indent = '') {
  const flat = JSON.stringify(value)
  const isTopLevel = indent === ''
  if (value === null || typeof value !== 'object' || (!isTopLevel && flat.length <= JSON_WIDTH)) return flat

  const inner = indent + '  '
  const items = Array.isArray(value)
    ? value.map((item) => renderJson(item, inner))
    : Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${renderJson(item, inner)}`)
  const [open, close] = Array.isArray(value) ? '[]' : '{}'
  return `${open}\n${fillLines(items, inner)}\n${indent}${close}`
}

function fillLines(items, indent) {
  const lines = []
  items.forEach((item, i) => {
    const text = i < items.length - 1 ? `${item},` : item
    const last = lines.at(-1)
    const fitsOnLastLine = last && !last.includes('\n') && !text.includes('\n') && last.length + text.length < JSON_WIDTH
    if (fitsOnLastLine) lines[lines.length - 1] = `${last} ${text}`
    else lines.push(text)
  })
  return lines.map((line) => indent + line).join('\n')
}

function parsed() {
  try {
    const names = ['context', 'lens', 'pr', 'dir', 'checkout']
    const options = Object.fromEntries(names.map((name) => [name, { type: 'string' }]))
    return parseArgs({ options, allowPositionals: true })
  } catch (error) {
    fail(error.message)
  }
}

export function fail(message) {
  console.error(message)
  process.exit(1)
}
