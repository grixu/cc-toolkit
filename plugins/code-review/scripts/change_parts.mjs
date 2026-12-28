#!/usr/bin/env node
// Splits the change under review into numbered parts small enough for one read, so no lens receives
// a diff the harness cut and check_coverage.mjs can tell which parts a lens received.
//
//   node change_parts.mjs --context <dir>     <dir> holds the scope.json the review prepared
//
// Writes <dir>/parts/001.diff … and <dir>/parts.json (receipts and contents, never for scanners), and
// adds to scope.json: `added`/`removed` per file, `parts` per active lens, the `parts` count and
// `outside_parts`, the files no part carries.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { EXTERNAL_REVIEWS, RECEIPT_BYTES, contextArgument, readJson } from './review_context.mjs'

// One part has to fit one Read (25,000 tokens, 2,000 lines) and one shell output (~30,000
// characters) on every host, with the line numbers those tools add.
const MAX_PART_BYTES = 24_000
const MAX_PART_LINES = 1_500
const LINE_NUMBER_BYTES = 8
const TRAILER_BYTES = 80
const MAX_PART_CONTENT_BYTES = MAX_PART_BYTES - TRAILER_BYTES

// Read silently cuts a line longer than 2,000 characters.
const MAX_LINE_CHARS = 1_800
const MAX_SOURCE_LINE_CHARS = 5_000
const CONTINUATION = '\\ continued: '

const JSON_WIDTH = 160
const ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template', '.env.dist'])
const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@([^]*)$/

function main() {
  const context = contextArgument()
  const scopePath = join(context, 'scope.json')
  const scope = readJson(scopePath)

  const { diffs, outside } = collectDiffs(scope)
  const parts = pack(diffs)

  writeParts(context, parts, diffs)
  writeFileSync(scopePath, renderJson(withParts(scope, parts, diffs, outside)) + '\n')
  console.log(`parts: ${parts.length} · changed lines: ${countLines(diffs)} · outside parts: ${outside.length}`)
}

function collectDiffs(scope) {
  const owners = lensesByFile(scope)
  const judged = new Map(scope.files.map((file) => [file.path, file]))
  const diffTextOf = diffReader(scope)
  const diffs = []
  const outside = []

  for (const [path, lenses] of owners) {
    const reason = keptOut(path, lenses, judged.has(path))
    if (reason) {
      outside.push({ path, reason })
      continue
    }

    const sections = sectionsOf(path, parseSections(diffTextOf(path)))

    if (sections.length === 0) outside.push({ path, reason: 'no readable change' })
    else if (sections.some(isBinary)) outside.push({ path, reason: 'binary' })
    else diffs.push({ path, sections, ...summarize(sections), group: [...lenses].sort().join(' ') })
  }
  return { diffs, outside }
}

function lensesByFile(scope) {
  const owners = new Map()
  for (const { lens, files } of scope.lenses.active) {
    if (EXTERNAL_REVIEWS.includes(lens)) continue
    for (const path of files) owners.set(path, (owners.get(path) ?? new Set()).add(lens))
  }
  return owners
}

// Lockfiles and generated output reach the spec lens alone, which looks up single lines in them.
function keptOut(path, lenses, isJudged) {
  if (isRealEnvFile(path)) return 'env file'
  if (!isJudged && [...lenses].every((lens) => lens === 'spec')) return 'read by the spec lens alone'
  return null
}

function isRealEnvFile(path) {
  const name = basename(path)
  return name.startsWith('.env') && !ENV_TEMPLATES.has(name)
}

// Git lists a deleted file that is still on disk as changed and as untracked; the change is the deletion.
function diffReader(scope) {
  if (!scope.diff_args) return (path) => addedFileDiff(scope.checkout, path)

  const oldPaths = changedPaths(scope)
  const untracked = untrackedPaths(scope.checkout)
  return (path) => {
    if (oldPaths.has(path)) return gitDiff(scope, path, oldPaths.get(path))
    return untracked.has(path) ? addedFileDiff(scope.checkout, path) : ''
  }
}

// Each changed path with the one it was renamed from, without which a renamed file reads as wholly
// added. Asking git for a path outside this list prints the files under a directory of that name.
function changedPaths(scope) {
  const fields = git(scope.checkout, ['diff', '--no-relative', '--name-status', '-z', '-M', ...scope.diff_args]).split('\0')
  const oldPaths = new Map()
  for (let i = 0; i + 1 < fields.length; ) {
    const moved = /^[RC]/.test(fields[i])
    if (moved) oldPaths.set(fields[i + 2], fields[i + 1])
    else oldPaths.set(fields[i + 1], null)
    i += moved ? 3 : 2
  }
  return oldPaths
}

function untrackedPaths(checkout) {
  return new Set(git(checkout, ['ls-files', '--others', '--exclude-standard', '--full-name', '-z']).split('\0'))
}

// Naming the old path of a file that used to be a real env file would print its removed secrets.
function gitDiff(scope, path, oldPath) {
  const paths = oldPath && !isRealEnvFile(oldPath) ? [oldPath, path] : [path]
  const readable = ['-U3', '-M', '--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short']
  return git(scope.checkout, ['diff', '--no-relative', ...readable, ...scope.diff_args, '--', ...paths])
}

function git(checkout, args) {
  const plainPrefixes = ['-c', 'core.quotepath=off', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false']
  return execFileSync('git', ['--literal-pathspecs', '-C', checkout, ...plainPrefixes, ...args], { encoding: 'utf8', maxBuffer: 1 << 30 })
}

function addedFileDiff(checkout, path) {
  const content = readWorkingCopy(resolve(checkout, path))
  if (content === null) return ''

  const header = [`diff --git a/${path} b/${path}`, 'new file']
  if (content.includes('\0')) return [...header, 'Binary files differ'].join('\n')
  if (content === '') return header.join('\n')

  const endsWithNewline = content.endsWith('\n')
  const lines = (endsWithNewline ? content.slice(0, -1) : content).split('\n')
  const body = lines.map((line) => `+${line}`)
  if (!endsWithNewline) body.push('\\ No newline at end of file')
  return [...header, '--- /dev/null', `+++ b/${path}`, `@@ -0,0 +1,${lines.length} @@`, ...body].join('\n')
}

// A link's target may sit outside the checkout, so its text is the change, as git records it.
function readWorkingCopy(file) {
  try {
    return lstatSync(file).isSymbolicLink() ? readlinkSync(file) : readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

// A file whose type changed comes as two sections, a deletion and an addition.
function parseSections(text) {
  const sections = []
  let oldLeft = 0
  let newLeft = 0

  for (const line of text.replace(/\n$/, '').split('\n')) {
    const section = sections.at(-1)
    const opening = line.match(HUNK_HEADER)

    if (line.startsWith('\\')) {
      section.hunks.at(-1).rows.at(-1).text.push(line)
    } else if (oldLeft > 0 || newLeft > 0) {
      section.hunks.at(-1).rows.push(toRow(line))
      if (line[0] !== '+') oldLeft--
      if (line[0] !== '-') newLeft--
    } else if (line.startsWith('diff --git ')) {
      sections.push({ header: [line], hunks: [] })
    } else if (opening) {
      section.hunks.push(openHunk(opening))
      oldLeft = Number(opening[2] ?? 1)
      newLeft = Number(opening[4] ?? 1)
    } else {
      section?.header.push(line)
    }
  }
  return sections
}

// Git also prints the files under a path that is a directory on one side of the change.
function sectionsOf(path, sections) {
  const own = sections.length > 1 ? sections.filter(({ header }) => header[0].endsWith(` b/${path}`)) : sections
  return own.map((section) => ({ ...section, path }))
}

function isBinary({ header }) {
  return header.some((line) => line.startsWith('Binary files '))
}

function summarize(sections) {
  const rows = sections.flatMap(({ hunks }) => hunks).flatMap((hunk) => hunk.rows)
  return { added: countSign(rows, '+'), removed: countSign(rows, '-'), cut: rows.some((row) => row.cut) }
}

// Git writes the line before the gap when a side has no lines.
function openHunk([, oldStart, oldCount, newStart, newCount, heading]) {
  return {
    oldLine: Number(oldStart) + (oldCount === '0' ? 1 : 0),
    newLine: Number(newStart) + (newCount === '0' ? 1 : 0),
    heading,
    rows: [],
  }
}

function toRow(line) {
  const cut = line.length > MAX_SOURCE_LINE_CHARS
  const [kept] = chunksOf(line, MAX_SOURCE_LINE_CHARS)

  const text = chunksOf(kept, MAX_LINE_CHARS).map((chunk, i) => (i === 0 ? chunk : CONTINUATION + chunk))
  if (cut) text.push(`\\ cut here: the line has ${line.length} characters`)

  return { sign: line[0], text, cut }
}

// The lookbehind keeps both halves of an emoji in one chunk.
function chunksOf(text, size) {
  return text.match(new RegExp(`[^]{1,${size}}(?<![\\uD800-\\uDBFF])`, 'g')) ?? ['']
}

function countSign(rows, sign) {
  return rows.filter((row) => row.sign === sign).length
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
  writeFileSync(join(context, 'parts.json'), renderJson({ parts: index, cut }) + '\n')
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

// scanners read scope.json with Read, which cuts long lines and stops after 2,000 of them, so
// neither compact nor one-value-per-line JSON is safe on a large change.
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

main()
