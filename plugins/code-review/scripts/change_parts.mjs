#!/usr/bin/env node
// Splits the change under review into numbered parts small enough for one read, so no lens receives
// a diff the harness cut and check_coverage.mjs can tell which parts a lens received.
//
//   node change_parts.mjs --context <dir>     <dir> holds the scope.json the review prepared
//
// Writes <dir>/parts/001.diff … and <dir>/parts.json (receipts and contents, never for scanners), and
// adds to scope.json: `added`/`removed` per file, `parts` per active lens, the `parts` count and
// `outside_parts`, the files no part carries.
import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { countSign, readChange } from './change_diffs.mjs'
import { EXTERNAL_REVIEWS, RECEIPT_BYTES, contextArgument, readJson, writeJson } from './review_context.mjs'

// One part has to fit one Read (25,000 tokens, 2,000 lines) and one shell output (~30,000
// characters) on every host, with the line numbers those tools add.
const MAX_PART_BYTES = 24_000
const MAX_PART_LINES = 1_500
const LINE_NUMBER_BYTES = 8
const TRAILER_BYTES = 80
const MAX_PART_CONTENT_BYTES = MAX_PART_BYTES - TRAILER_BYTES

function main() {
  const context = contextArgument()
  const scopePath = join(context, 'scope.json')
  const scope = readJson(scopePath)

  const { diffs, outside } = readChange(scope)
  const parts = pack(diffs)

  writeParts(context, parts, diffs)
  writeJson(scopePath, withParts(scope, parts, diffs, outside))
  console.log(`parts: ${parts.length} · changed lines: ${countLines(diffs)} · outside parts: ${outside.length}`)
}

function countRowsWithout(rows, sign) {
  return rows.length - countSign(rows, sign)
}

// Files read by the same lenses share parts, so a lens reads few lines that are not its own. A group
// small enough for the room left joins the part before it.
function pack(diffs) {
  const packer = new Packer()

  for (const sections of sectionsByGroup(diffs)) {
    if (!packer.hasRoom(sections.flatMap(wholeSection))) packer.startPart()
    sections.forEach((section) => packer.add(section))
  }
  return packer.parts.filter((part) => part.pieces.length > 0)
}

function sectionsByGroup(diffs) {
  const groups = new Map()
  for (const { group, sections } of [...diffs].sort((a, b) => compare(a.group, b.group) || compare(a.path, b.path))) {
    groups.set(group, [...(groups.get(group) ?? []), ...sections])
  }
  return groups.values()
}

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function wholeSection({ header, hunks }) {
  return [...header, ...hunks.flatMap(renderHunk)]
}

function fits(lines) {
  return isWithinPartLimits(lines.length, byteCost(lines))
}

function isWithinPartLimits(lineCount, bytes) {
  return lineCount <= MAX_PART_LINES && bytes <= MAX_PART_CONTENT_BYTES
}

function byteCost(lines) {
  return lines.reduce((sum, line) => sum + Buffer.byteLength(line) + LINE_NUMBER_BYTES, 0)
}

function renderHunk({ oldLine, newLine, heading, rows }) {
  const oldCount = countRowsWithout(rows, '+')
  const newCount = countRowsWithout(rows, '-')
  const oldStart = oldCount === 0 ? oldLine - 1 : oldLine
  const newStart = newCount === 0 ? newLine - 1 : newLine
  return [`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@${heading}`, ...rows.flatMap((row) => row.text)]
}

class Packer {
  parts = [emptyPart()]

  get current() {
    return this.parts.at(-1)
  }

  startPart() {
    if (this.current.pieces.length > 0) this.parts.push(emptyPart())
  }

  add(section) {
    const whole = wholeSection(section)
    if (!this.hasRoom(whole)) this.startPart()
    if (this.hasRoom(whole)) this.append(section, whole, section.hunks)
    else section.hunks.forEach((hunk) => this.addHunk(section, hunk))
  }

  addHunk(section, hunk) {
    if (!this.hasRoom(this.withHeader(section, renderHunk(hunk)))) this.startPart()

    let rest = hunk
    while (rest.rows.length > 0) {
      const isFresh = this.current.pieces.length === 0
      const count = Math.max(this.rowsThatFit(section, rest), isFresh ? 1 : 0)
      if (count === 0) {
        this.startPart()
        continue
      }
      const [head, tail] = splitHunk(rest, count)
      this.append(section, this.withHeader(section, renderHunk(head)), [head])
      rest = tail
    }
  }

  // Costs rows one by one: rendering every candidate length would be quadratic on a large file.
  rowsThatFit(section, hunk) {
    const opening = [...this.withHeader(section, []), renderHunk(hunk)[0]]
    let bytes = byteCost(this.current.lines) + byteCost(opening)
    let lines = this.current.lines.length + opening.length

    const firstOver = hunk.rows.findIndex((row) => {
      bytes += byteCost(row.text)
      lines += row.text.length
      return !isWithinPartLimits(lines, bytes)
    })
    return firstOver < 0 ? hunk.rows.length : firstOver
  }

  withHeader(section, lines) {
    return this.current.lastSection === section ? lines : [...section.header, ...lines]
  }

  hasRoom(lines) {
    return fits([...this.current.lines, ...lines])
  }

  append(section, lines, hunks) {
    const { pieces } = this.current
    const changedLines = countChangedRows(hunks)

    this.current.lines.push(...lines)
    this.current.lastSection = section
    if (pieces.at(-1)?.path === section.path) pieces.at(-1).changedLines += changedLines
    else pieces.push({ path: section.path, changedLines })
  }
}

function emptyPart() {
  return { lines: [], pieces: [], lastSection: null }
}

function splitHunk(hunk, count) {
  const head = { ...hunk, rows: hunk.rows.slice(0, count) }
  const tail = {
    ...hunk,
    oldLine: hunk.oldLine + countRowsWithout(head.rows, '+'),
    newLine: hunk.newLine + countRowsWithout(head.rows, '-'),
    rows: hunk.rows.slice(count),
  }
  return [head, tail]
}

function countChangedRows(hunks) {
  const rows = hunks.flatMap((hunk) => hunk.rows)
  return countSign(rows, '+') + countSign(rows, '-')
}

function writeParts(context, parts, diffs) {
  const directory = join(context, 'parts')
  rmSync(directory, { recursive: true, force: true })
  mkdirSync(directory, { recursive: true })

  const index = parts.map(({ lines, pieces }, i) => {
    const number = i + 1
    const receipt = randomBytes(RECEIPT_BYTES).toString('hex')
    const trailer = `# end of part ${number} of ${parts.length} · receipt ${receipt}`
    writeFileSync(join(directory, partName(number)), [...lines, trailer].join('\n') + '\n')
    return { number, receipt, files: pieces }
  })
  const cut = diffs.filter((diff) => diff.cut).map((diff) => diff.path)
  writeJson(join(context, 'parts.json'), { parts: index, cut })
}

function partName(number) {
  return `${String(number).padStart(3, '0')}.diff`
}

function withParts(scope, parts, diffs, outside) {
  const counts = new Map(diffs.map(({ path, added, removed }) => [path, { added, removed }]))
  const partsOf = (paths) => {
    const wanted = new Set(paths)
    return parts.flatMap((part, i) => (part.pieces.some((piece) => wanted.has(piece.path)) ? [i + 1] : []))
  }
  const active = scope.lenses.active.map((entry) =>
    EXTERNAL_REVIEWS.includes(entry.lens) ? entry : { ...entry, parts: partsOf(entry.files) },
  )

  return {
    ...scope,
    files: scope.files.map((file) => ({ ...file, ...counts.get(file.path) })),
    skipped: scope.skipped.map((file) => ({ ...file, ...counts.get(file.path) })),
    parts: parts.length,
    outside_parts: outside,
    lenses: { ...scope.lenses, active },
  }
}

function countLines(diffs) {
  return diffs.reduce((sum, { added, removed }) => sum + added + removed, 0)
}

main()
