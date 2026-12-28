// Finds cited code again by the content of its lines, so an answer survives moved line numbers.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { hash } from './change_diffs.mjs'

const DIGEST_LENGTH = 12

export function citedHashes(code, [first, last]) {
  return code.filter(({ number }) => number >= first && number <= last).map((line) => line.hash)
}

export function findSite({ first, hashes }, code) {
  const matches = (start) => hashes.every((lineHash, offset) => code[start + offset]?.hash === lineHash)
  return nearestRange(code, first, hashes.length, matches)
}

export function digestLines(lineHashes) {
  return hash(lineHashes.join('\n')).slice(0, DIGEST_LENGTH)
}

export function findDigest({ first, count, digest }, code) {
  const hashes = code.map((line) => line.hash)
  const matches = (start) => start + count <= code.length && digestLines(hashes.slice(start, start + count)) === digest
  return nearestRange(code, first, count, matches)
}

// The same lines may occur more than once; the copy nearest to the old place is the likely one.
function nearestRange(code, first, count, matches) {
  const starts = code
    .map((_, i) => i)
    .filter(matches)
    .sort((a, b) => Math.abs(code[a].number - first) - Math.abs(code[b].number - first))
  if (starts.length === 0) return null

  return [code[starts[0]].number, code[starts[0] + count - 1].number]
}

export function codeLines(checkout, path) {
  const file = join(checkout, path)
  if (!existsSync(file) || !statSync(file).isFile()) return []

  return readFileSync(file, 'utf8')
    .split('\n')
    .map((line, i) => ({ number: i + 1, code: line.replace(/\s+/g, '') }))
    .filter(({ code }) => code !== '')
    .map(({ number, code }) => ({ number, hash: hash(code) }))
}
