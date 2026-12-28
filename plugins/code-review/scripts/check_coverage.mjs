#!/usr/bin/env node
// Measures which changed lines each lens received, from the receipts its output lists.
//
//   node check_coverage.mjs --context <dir> [--lens <lens>]
//
// Prints JSON: `lenses`, each with `files` and `lines` as read/total, `missing_parts`, `cut` (files with
// a line too long to show whole) and `unknown_receipts`; and `lines`, the changed lines read by every lens
// that owns them, among the lenses reported. It never prints a receipt: a scanner runs this too, and could copy one it never read.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXTERNAL_REVIEWS, RECEIPT_BYTES, contextArgument, optionalArgument, readJson } from './review_context.mjs'

const RECEIPT = new RegExp(`\\b[0-9a-f]{${RECEIPT_BYTES * 2}}\\b`, 'g')

function main() {
  const context = contextArgument()
  const { parts, cut } = readJson(join(context, 'parts.json'))
  const active = readJson(join(context, 'scope.json')).lenses.active.filter(({ lens }) => !EXTERNAL_REVIEWS.includes(lens))
  const wanted = optionalArgument('lens')

  const readings = active
    .filter(({ lens }) => !wanted || lens === wanted)
    .map((entry) => measure(entry, parts, cut, listedReceipts(context, entry.lens)))

  console.log(JSON.stringify({ lenses: readings.map(({ report }) => report), lines: readByEveryOwner(readings, parts) }, null, 2))
}

function listedReceipts(context, lens) {
  let output = ''
  try {
    output = readFileSync(join(context, `${lens}.md`), 'utf8')
  } catch {
    // A lens without an output read nothing; whether it reported at all is the merge's check.
  }
  const line = output.match(/^Receipts:(.*)$/m)?.[1] ?? ''
  return new Set(line.match(RECEIPT) ?? [])
}

function measure({ lens, files }, parts, cut, receipts) {
  const owned = new Set(files)
  const ownParts = parts
    .map((part) => ({ ...part, files: part.files.filter(({ path }) => owned.has(path)) }))
    .filter((part) => part.files.length > 0)
  const missing = ownParts.filter(({ receipt }) => !receipts.has(receipt))
  const known = new Set(parts.map(({ receipt }) => receipt))

  const ownFileCount = pathsIn(ownParts).size
  const ownLineCount = linesIn(ownParts)

  const report = {
    lens,
    files: { read: ownFileCount - pathsIn(missing).size, total: ownFileCount },
    lines: { read: ownLineCount - linesIn(missing), total: ownLineCount },
    missing_parts: missing.map(({ number }) => number),
    cut: cut.filter((path) => owned.has(path)),
    unknown_receipts: [...receipts].filter((receipt) => !known.has(receipt)).length,
  }
  return { owned, report }
}

function pathsIn(parts) {
  return new Set(parts.flatMap(({ files }) => files.map(({ path }) => path)))
}

function linesIn(parts) {
  return parts.flatMap(({ files }) => files).reduce((sum, { changedLines }) => sum + changedLines, 0)
}

function readByEveryOwner(readings, parts) {
  const coverage = { read: 0, total: 0 }
  for (const { number, files } of parts) {
    for (const { path, changedLines } of files) {
      const owners = readings.filter(({ owned }) => owned.has(path))
      if (owners.length === 0) continue
      coverage.total += changedLines
      if (owners.every(({ report }) => !report.missing_parts.includes(number))) coverage.read += changedLines
    }
  }
  return coverage
}

main()
