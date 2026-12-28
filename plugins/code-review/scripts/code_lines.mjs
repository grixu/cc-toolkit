// Finds cited code again by the content of its lines, so an answer survives moved line numbers.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { hash } from './change_diffs.mjs'

const DIGEST_LENGTH = 12

export function citedHashes(code, [first, last]) {
  return code.filter(({ number }) => number >= first && number <= last).map((line) => line.hash)
}

// The same lines may occur more than once; the copy nearest to the old place is the likely one.
export function findSite({ first, hashes }, code) {
  const starts = code
    .map((_, i) => i)
    .filter((start) => hashes.every((lineHash, offset) => code[start + offset]?.hash === lineHash))
    .sort((a, b) => Math.abs(code[a].number - first) - Math.abs(code[b].number - first))
  if (starts.length === 0) return null

  return [code[starts[0]].number, code[starts[0] + hashes.length - 1].number]
}

export function siteOf(code, range) {
  const hashes = citedHashes(code, range)
  const lines = { count: hashes.length, digest: digestLines(hashes) }
  const copies = copiesOf(lines, code)
  return { ...lines, copy: copies.findIndex(([first]) => first >= range[0]) + 1, copies: copies.length }
}

// An answer about one copy must not pass to another, so a changed number of copies finds none.
export function findCopy({ copy, copies, ...lines }, code) {
  const found = copiesOf(lines, code)
  return found.length === copies ? found[copy - 1] : null
}

function copiesOf({ count, digest }, code) {
  return code
    .map((_, start) => code.slice(start, start + count))
    .filter((lines) => lines.length === count && digestLines(lines.map((line) => line.hash)) === digest)
    .map((lines) => [lines[0].number, lines.at(-1).number])
}

function digestLines(lineHashes) {
  return hash(lineHashes.join('\n')).slice(0, DIGEST_LENGTH)
}

export function codeLines(checkout, path) {
  const file = join(checkout, path)
  if (!existsSync(file) || !statSync(file).isFile()) return []

  // A pull request may commit a link, to the file or to a directory above it, and its target is no part of the change.
  const isLinked = realpathSync(file) !== join(realpathSync(checkout), path)
  if (isLinked) return []

  return readFileSync(file, 'utf8')
    .split('\n')
    .map((line, i) => ({ number: i + 1, code: line.replace(/\s+/g, '') }))
    .filter(({ code }) => code !== '')
    .map(({ number, code }) => ({ number, hash: hash(code) }))
}
