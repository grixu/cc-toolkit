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
import { EXTERNAL_REVIEWS, contextArgument, readJson } from './review_context.mjs'

// One part has to fit one Read (25,000 tokens, 2,000 lines) and one shell output (~30,000
// characters) on every host, with the line numbers those tools add.
const MAX_PART_BYTES = 24_000
const MAX_PART_LINES = 1_500
const LINE_NUMBER_BYTES = 8
const TRAILER_BYTES = 80

// Read cuts a longer line without a word.
const MAX_LINE_CHARS = 1_800
const MAX_SOURCE_LINE_CHARS = 5_000
const CONTINUATION = '\\ continued: '

const JSON_WIDTH = 160
const ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template', '.env.dist'])
const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/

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
  const oldPaths = scope.diff_args ? renamedFrom(scope) : new Map()
  const diffs = []
  const outside = []

  for (const [path, lenses] of owners) {
    const reason = keptOut(path, lenses, judged.has(path))
    if (reason) {
      outside.push({ path, reason })
      continue
    }

    const added = !scope.diff_args || isUntracked(judged.get(path) ?? skippedEntry(scope, path))
    const text = added ? addedFileDiff(scope.checkout, path) : gitDiff(scope, path, oldPaths.get(path))
    const diff = text && !/^(Binary files |GIT binary patch)/m.test(headerOf(text)) ? parseDiff(path, text) : null

    if (diff) diffs.push({ ...diff, group: [...lenses].sort().join(' ') })
    else outside.push({ path, reason: text ? 'binary' : 'no readable change' })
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

function skippedEntry(scope, path) {
  return scope.skipped.find((file) => file.path === path)
}

function isUntracked(entry) {
  return entry?.untracked === true
}

// A diff limited to the new path alone shows a renamed file as wholly added.
function renamedFrom(scope) {
  const fields = git(scope.checkout, ['diff', '--no-relative', '--name-status', '-z', '-M', ...scope.diff_args]).split('\0')
  const renames = new Map()
  for (let i = 0; i + 1 < fields.length; ) {
    const moved = /^[RC]/.test(fields[i])
    if (moved) renames.set(fields[i + 2], fields[i + 1])
    i += moved ? 3 : 2
  }
  return renames
}

function gitDiff(scope, path, oldPath) {
  const paths = [oldPath, path].filter(Boolean)
  return git(scope.checkout, ['diff', '--no-relative', '-U3', '-M', '--no-color', '--no-ext-diff', '--no-textconv', ...scope.diff_args, '--', ...paths])
}

function git(checkout, args) {
  const plainPrefixes = ['-c', 'core.quotepath=off', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false']
  return execFileSync('git', ['--literal-pathspecs', '-C', checkout, ...plainPrefixes, ...args], { encoding: 'utf8', maxBuffer: 1 << 30 })
}

function addedFileDiff(checkout, path) {
  const content = readUntracked(resolve(checkout, path))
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
function readUntracked(file) {
  try {
    return lstatSync(file).isSymbolicLink() ? readlinkSync(file) : readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function headerOf(text) {
  const firstHunk = text.search(/^@@ /m)
  return firstHunk < 0 ? text : text.slice(0, firstHunk)
}

function parseDiff(path, text) {
  const lines = text.replace(/\n$/, '').split('\n')
  const firstHunk = lines.findIndex((line) => HUNK_HEADER.test(line))
  const header = firstHunk < 0 ? lines : lines.slice(0, firstHunk)
  const hunks = []

  for (const line of firstHunk < 0 ? [] : lines.slice(firstHunk)) {
    const opening = line.match(HUNK_HEADER)
    if (opening) hunks.push(openHunk(opening))
    else if (line.startsWith('\\')) hunks.at(-1).rows.at(-1).text.push(line)
    else hunks.at(-1).rows.push(toRow(line))
  }

  const rows = hunks.flatMap((hunk) => hunk.rows)
  return { path, header, hunks, added: countSign(rows, '+'), removed: countSign(rows, '-'), cut: rows.some((row) => row.cut) }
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
  const kept = cut ? line.slice(0, MAX_SOURCE_LINE_CHARS) : line
  const text = [kept.slice(0, MAX_LINE_CHARS)]
  for (let at = MAX_LINE_CHARS; at < kept.length; at += MAX_LINE_CHARS) text.push(CONTINUATION + kept.slice(at, at + MAX_LINE_CHARS))
  if (cut) text.push(`\\ cut here: the line has ${line.length} characters`)
  return { sign: line[0], text, cut }
}

function countSign(rows, sign) {
  return rows.filter((row) => row.sign === sign).length
}

// Files read by the same lenses share parts, so a lens reads few lines that are not its own. A change
// that fits one part stays whole, whatever its lenses.
function pack(diffs) {
  const packer = new Packer()
  const ordered = [...diffs].sort((a, b) => compare(a.group, b.group) || compare(a.path, b.path))
  const fitsOnePart = fits(ordered.flatMap(wholeFile))

  let group = null
  for (const diff of ordered) {
    if (!fitsOnePart && diff.group !== group) packer.startPart()
    group = diff.group
    packer.add(diff)
  }
  return packer.parts.filter((part) => part.pieces.length > 0)
}

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function wholeFile(diff) {
  return [...diff.header, ...diff.hunks.flatMap(renderHunk)]
}

function fits(lines) {
  return lines.length <= MAX_PART_LINES && byteCost(lines) <= MAX_PART_BYTES - TRAILER_BYTES
}

function byteCost(lines) {
  return lines.reduce((sum, line) => sum + Buffer.byteLength(line) + LINE_NUMBER_BYTES, 0)
}

function renderHunk({ oldLine, newLine, heading, rows }) {
  const oldCount = rows.filter((row) => row.sign !== '+').length
  const newCount = rows.filter((row) => row.sign !== '-').length
  const oldStart = oldCount === 0 ? oldLine - 1 : oldLine
  const newStart = newCount === 0 ? newLine - 1 : newLine
  return [`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@${heading}`, ...rows.flatMap((row) => row.text)]
}

class Packer {
  parts = [{ lines: [], pieces: [] }]

  get current() {
    return this.parts.at(-1)
  }

  startPart() {
    if (this.current.pieces.length > 0) this.parts.push({ lines: [], pieces: [] })
  }

  add(diff) {
    const whole = wholeFile(diff)
    if (!this.hasRoom(whole)) this.startPart()
    if (this.hasRoom(whole)) this.append(diff, whole, diff.added + diff.removed)
    else diff.hunks.forEach((hunk) => this.addHunk(diff, hunk))
  }

  addHunk(diff, hunk) {
    if (!this.hasRoom(this.withHeader(diff, renderHunk(hunk)))) this.startPart()

    let rest = hunk
    while (rest.rows.length > 0) {
      const isFresh = this.current.pieces.length === 0
      const count = Math.max(this.rowsThatFit(diff, rest), isFresh ? 1 : 0)
      if (count === 0) {
        this.startPart()
        continue
      }
      const [head, tail] = splitHunk(rest, count)
      this.append(diff, this.withHeader(diff, renderHunk(head)), changedRows(head))
      rest = tail
    }
  }

  // Costs rows one by one: rendering every candidate length would be quadratic on a large file.
  rowsThatFit(diff, hunk) {
    const opening = [...this.withHeader(diff, []), renderHunk(hunk)[0]]
    let bytes = byteCost(this.current.lines) + byteCost(opening)
    let lines = this.current.lines.length + opening.length

    const firstOver = hunk.rows.findIndex((row) => {
      bytes += byteCost(row.text)
      lines += row.text.length
      return lines > MAX_PART_LINES || bytes > MAX_PART_BYTES - TRAILER_BYTES
    })
    return firstOver < 0 ? hunk.rows.length : firstOver
  }

  withHeader(diff, lines) {
    return this.current.pieces.at(-1)?.path === diff.path ? lines : [...diff.header, ...lines]
  }

  hasRoom(lines) {
    return fits([...this.current.lines, ...lines])
  }

  append(diff, lines, changed) {
    const { pieces } = this.current
    this.current.lines.push(...lines)
    if (pieces.at(-1)?.path === diff.path) pieces.at(-1).lines += changed
    else pieces.push({ path: diff.path, lines: changed })
  }
}

function splitHunk(hunk, count) {
  const head = { ...hunk, rows: hunk.rows.slice(0, count) }
  const tail = {
    ...hunk,
    oldLine: hunk.oldLine + head.rows.filter((row) => row.sign !== '+').length,
    newLine: hunk.newLine + head.rows.filter((row) => row.sign !== '-').length,
    rows: hunk.rows.slice(count),
  }
  return [head, tail]
}

function changedRows({ rows }) {
  return countSign(rows, '+') + countSign(rows, '-')
}

function writeParts(context, parts, diffs) {
  const directory = join(context, 'parts')
  rmSync(directory, { recursive: true, force: true })
  mkdirSync(directory, { recursive: true })

  const index = parts.map(({ lines, pieces }, i) => {
    const number = i + 1
    const receipt = randomBytes(4).toString('hex')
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
    if (last && !last.includes('\n') && !text.includes('\n') && last.length + text.length < JSON_WIDTH) lines[lines.length - 1] = `${last} ${text}`
    else lines.push(text)
  })
  return lines.map((line) => indent + line).join('\n')
}

main()
