// Compares the receipts each lens lists with the parts it was given.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RECEIPT_BYTES, isExternalReview, readJson } from './review_context.mjs'

const RECEIPT = new RegExp(`\\b[0-9a-f]{${RECEIPT_BYTES * 2}}\\b`, 'g')

export function measureCoverage(context, wantedLens) {
  const { parts, cut } = readJson(join(context, 'parts.json'))
  const readings = activeLenses(context)
    .filter(({ lens }) => !wantedLens || lens === wantedLens)
    .map((entry) => measure(entry, parts, cut, listedReceipts(lensOutput(context, entry.lens))))

  return { lenses: readings.map(({ report }) => report), lines: readByEveryOwner(readings, parts) }
}

// A file no part carries has no receipt, so the header's own count is the only evidence for it.
export function filesReadWhole(context) {
  const partsPath = join(context, 'parts.json')
  const parts = existsSync(partsPath) ? readJson(partsPath).parts : []
  const inParts = pathsIn(parts)

  return activeLenses(context).map(({ lens, files }) => {
    const output = lensOutput(context, lens)
    const receipts = listedReceipts(output)
    const unread = pathsIn(parts.filter(({ receipt }) => !receipts.has(receipt)))
    const claimsEveryFile = hasClaimedEveryFile(output)

    return { lens, files: files.filter((path) => (inParts.has(path) ? !unread.has(path) : claimsEveryFile)) }
  })
}

function hasClaimedEveryFile(output) {
  const [, judged, total] = output.match(/^Lens: .* · files judged: (\d+) of (\d+)/m) ?? []
  return Number(judged) > 0 && judged === total
}

function activeLenses(context) {
  return readJson(join(context, 'scope.json')).lenses.active.filter(({ lens }) => !isExternalReview(lens))
}

// A lens without an output read nothing; whether it reported at all is the merge's check.
function lensOutput(context, lens) {
  const path = join(context, `${lens}.md`)
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

function listedReceipts(output) {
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
