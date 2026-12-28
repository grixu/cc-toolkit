// Reads the change under review from git, one entry per file, as parsed hunks.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, lstatSync, readFileSync, readlinkSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { isExternalReview, optionalArgument } from './review_context.mjs'

// Read silently cuts a line longer than 2,000 characters.
const MAX_LINE_CHARS = 1_800
const MAX_SOURCE_LINE_CHARS = 5_000
const CONTINUATION = '\\ continued: '

const FILE_MODE = '100644'
const EXECUTABLE_MODE = '100755'
const LINK_MODE = '120000'

const ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template', '.env.dist'])
const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@([^]*)$/

export function readChange(scope) {
  const owners = lensesByFile(scope)
  const judged = new Set(scope.files.map(({ path }) => path))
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

// One hash per file, the same after a rebase, a force-push or a commit of work reviewed uncommitted.
export function digestChange(scope) {
  // Latin-1 keeps every byte apart, where UTF-8 would turn all invalid ones into the same character.
  const diffTextOf = diffReader(scope, 'latin1')
  return Object.fromEntries([...lensesByFile(scope).keys()].map((path) => [path, digestOf(diffTextOf(path))]))
}

function digestOf(text) {
  // A binary diff shows no content, so its index line is the only trace of what changed.
  const isBinaryChange = /^Binary files /m.test(text)
  const unstable = isBinaryChange ? /^(diff --git|---|\+\+\+) / : /^(diff --git|index|---|\+\+\+) /
  let isHeader = true

  const lines = text.replace(/\n$/, '').split('\n').flatMap((line) => {
    if (line.startsWith('diff --git ')) isHeader = true
    if (line.startsWith('@@ ')) isHeader = false
    if (isHeader && unstable.test(line)) return []
    return line.replace(HUNK_HEADER, '@@$5').replace(/^Binary files .*/, 'Binary files differ')
  })
  return hash(lines.join('\n'))
}

export function hash(content) {
  return createHash('sha256').update(content).digest('hex')
}

// Git lists a deleted file that is still on disk as changed and as untracked; the change is the deletion.
function diffReader(scope, encoding = 'utf8') {
  if (!scope.diff_args) return (path) => addedFileDiff(scope.checkout, path, encoding)

  const oldPaths = changedPaths(scope)
  const untracked = untrackedPaths(scope.checkout)
  return (path) => {
    if (oldPaths.has(path)) return gitDiff(scope, path, oldPaths.get(path), encoding)
    return untracked.has(path) ? addedFileDiff(scope.checkout, path, encoding) : ''
  }
}

function lensesByFile(scope) {
  const owners = new Map()
  for (const { lens, files } of scope.lenses.active) {
    if (isExternalReview(lens)) continue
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
function gitDiff(scope, path, oldPath, encoding) {
  const paths = oldPath && !isRealEnvFile(oldPath) ? [oldPath, path] : [path]
  const readable = ['-U3', '--full-index', '-M', '--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short']
  return git(scope.checkout, ['diff', '--no-relative', ...readable, ...scope.diff_args, '--', ...paths], { encoding })
}

export function git(checkout, args, { literalPaths = true, encoding = 'utf8', quiet = false, timeout } = {}) {
  const pathspecs = literalPaths ? ['--literal-pathspecs'] : []
  const plainPrefixes = ['-c', 'core.quotepath=off', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false']
  return execFileSync('git', [...pathspecs, '-C', checkout, ...plainPrefixes, ...args], {
    encoding,
    timeout,
    maxBuffer: 1 << 30,
    stdio: quiet ? ['ignore', 'pipe', 'ignore'] : undefined,
  })
}

// Null on a detached HEAD.
export function checkedOutBranch(checkout) {
  return git(checkout, ['branch', '--show-current']).trim() || null
}

export function checkoutArgument() {
  return git(optionalArgument('checkout') ?? '.', ['rev-parse', '--show-toplevel']).trim()
}

function addedFileDiff(checkout, path, encoding) {
  const working = readWorkingCopy(resolve(checkout, path), encoding)
  if (working === null) return ''

  const { content, mode } = working
  const header = [`diff --git a/${path} b/${path}`, `new file mode ${mode}`]
  if (content.includes('\0')) return [...header, addedBlobLine(checkout, path), 'Binary files differ'].join('\n')
  if (content === '') return header.join('\n')

  const endsWithNewline = content.endsWith('\n')
  const lines = (endsWithNewline ? content.slice(0, -1) : content).split('\n')
  const body = lines.map((line) => `+${line}`)
  if (!endsWithNewline) body.push('\\ No newline at end of file')
  return [...header, '--- /dev/null', `+++ b/${path}`, `@@ -0,0 +1,${lines.length} @@`, ...body].join('\n')
}

// A link's target may sit outside the checkout, so its text is the change, as git records it.
function readWorkingCopy(file, encoding) {
  try {
    const stats = lstatSync(file)
    if (stats.isSymbolicLink()) return { content: readlinkSync(file, encoding), mode: LINK_MODE }
    return { content: readFileSync(file, encoding), mode: stats.mode & constants.S_IXUSR ? EXECUTABLE_MODE : FILE_MODE }
  } catch {
    return null
  }
}

// As git writes it once the file is committed.
function addedBlobLine(checkout, path) {
  const id = git(checkout, ['hash-object', '--', path]).trim()
  return `index ${'0'.repeat(id.length)}..${id}`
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

export function countSign(rows, sign) {
  return rows.filter((row) => row.sign === sign).length
}
