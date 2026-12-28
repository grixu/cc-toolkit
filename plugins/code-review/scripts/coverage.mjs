// Compares the receipts each lens lists with the parts it was given.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXTERNAL_REVIEWS, RECEIPT_BYTES, readJson } from './review_context.mjs'

const RECEIPT = new RegExp(`\\b[0-9a-f]{${RECEIPT_BYTES * 2}}\\b`, 'g')

export function measureCoverage(context, wantedLens) {
  const { parts, cut } = readJson(join(context, 'parts.json'))
  const active = readJson(join(context, 'scope.json')).lenses.active.filter(({ lens }) => !EXTERNAL_REVIEWS.includes(lens))

  const readings = active
    .filter(({ lens }) => !wantedLens || lens === wantedLens)
    .map((entry) => measure(entry, parts, cut, listedReceipts(context, entry.lens)))

  return { lenses: readings.map(({ report }) => report), lines: readByEveryOwner(readings, parts) }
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
