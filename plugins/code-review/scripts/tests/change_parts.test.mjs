import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..')
const MAX_READ_BYTES = 24_000
const MAX_READ_LINES = 2_000
const MAX_READ_LINE_CHARS = 2_000

let root, checkout, context

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'change-parts-'))
  checkout = join(root, 'repo')
  context = join(root, 'context')
  mkdirSync(checkout)
  mkdirSync(context)
  git('init', '-q')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test('a small change stays in one part whatever lenses its files have', () => {
  commit({ 'src/a.ts': 'old\n', 'docs/a.md': 'old\n' })
  commit({ 'src/a.ts': 'new\n', 'docs/a.md': 'new\n' })

  const { scope, parts } = split({ security: ['src/a.ts'], coherence: ['src/a.ts', 'docs/a.md'] })

  assert.equal(parts.length, 1)
  assert.deepEqual(partsByLens(scope), { security: [1], coherence: [1] })
  assert.deepEqual(scope.files[0], { path: 'src/a.ts', status: 'M', kind: 'source', added: 1, removed: 1 })
})

test('a large file is split into parts that each fit one read and lose no changed line', () => {
  commit({ 'src/big.ts': numbered('old', 3_000) })
  commit({ 'src/big.ts': numbered('new', 3_000) })

  const { parts } = split({ security: ['src/big.ts'] })

  assert.ok(parts.length > 1)
  parts.forEach(assertFitsOneRead)
  assert.deepEqual(changedLines(parts), changedLines([git('diff', 'HEAD~1..HEAD')]))
})

test('every split part is a diff git can read, with line numbers of the real file', () => {
  const before = Array.from({ length: 4_000 }, (_, i) => `line ${i + 1} with some text to fill the row`)
  const after = before.map((line, i) => (i % 3 === 0 ? line.toUpperCase() : line))
  commit({ 'src/big.ts': before.join('\n') + '\n' })
  commit({ 'src/big.ts': after.join('\n') + '\n' })

  const { parts } = split({ security: ['src/big.ts'] })

  assert.ok(parts.length > 1)
  assert.equal(parts.map(numstat).reduce((sum, stat) => sum + stat.added, 0), 1_334)
  for (const { newLine, text } of parts.flatMap(addedLinesWithNumbers)) assert.equal(after[newLine - 1], text)
})

test('files with the same lenses share parts, so a lens skips the parts it does not own', () => {
  const files = { 'src/a.ts': 'a', 'src/b.ts': 'b', 'docs/a.md': 'c', 'docs/b.md': 'd' }
  commit(mapValues(files, (word) => numbered(word, 10)))
  commit(mapValues(files, (word) => numbered(word + word, 400)))

  const { scope } = split({ security: ['src/a.ts', 'src/b.ts'], coherence: Object.keys(files) })

  const { security, coherence } = partsByLens(scope)
  assert.ok(security.length < coherence.length)
  assert.equal(coherence.length, scope.parts)
})

test('a renamed file shows only the lines that changed', () => {
  commit({ 'src/old.ts': numbered('same', 50) })
  git('mv', 'src/old.ts', 'src/new.ts')
  commit({ 'src/new.ts': numbered('same', 50) + 'one more\n' })

  const { scope, parts } = split({ security: ['src/new.ts'] })

  assert.match(parts[0], /rename from src\/old\.ts/)
  assert.equal(scope.files[0].added, 1)
})

test('a deleted file shows its removed lines', () => {
  commit({ 'src/gone.ts': 'guard()\n' })
  git('rm', '-q', 'src/gone.ts')
  git('commit', '-qm', 'remove')

  const { parts } = split({ regressions: ['src/gone.ts'] })

  assert.match(parts[0], /^-guard\(\)$/m)
})

test('untracked files, named paths and links read as added lines', () => {
  writeFileSync(join(checkout, 'new.ts'), 'one\ntwo')
  symlinkSync('/etc/hosts', join(checkout, 'link'))

  const { scope, parts } = split({ security: ['new.ts', 'link'] }, { diff_args: null })

  assert.match(parts[0], /@@ -0,0 \+1,2 @@\n\+one\n\+two\n\\ No newline/)
  assert.match(parts[0], /^\+\/etc\/hosts$/m)
  assert.deepEqual(scope.files.map((file) => file.added), [2, 1])
})

test('a path with spaces and non-ASCII letters keeps its name', () => {
  commit({ 'src/za żółć.ts': 'old\n' })
  commit({ 'src/za żółć.ts': 'new\n' })

  const { parts } = split({ security: ['src/za żółć.ts'] })

  assert.match(parts[0], /src\/za żółć\.ts/)
})

test('a long line is wrapped whole, and an over-long one is cut and reported', () => {
  commit({ 'a.ts': '', 'b.ts': '' })
  commit({ 'a.ts': 'x'.repeat(4_000) + 'END\n', 'b.ts': 'y'.repeat(60_000) + 'END\n' })

  const { parts } = split({ security: ['a.ts', 'b.ts'] })

  parts.forEach(assertFitsOneRead)
  assert.match(parts.join(''), /x+END/)
  assert.doesNotMatch(parts.join(''), /y+END/)
  assert.deepEqual(coverage().lenses[0].cut, ['b.ts'])
})

test('env files, binaries and what only the spec lens reads stay outside the parts, with a reason', () => {
  commit({ '.env.local': 'TOKEN=secret\n', '.env.example': 'TOKEN=\n', 'logo.png': 'a\0b', 'pnpm-lock.yaml': 'lock\n' })
  const paths = ['.env.local', '.env.example', 'logo.png']

  const { scope, parts } = split(
    { coherence: paths, spec: [...paths, 'pnpm-lock.yaml'] },
    { diff_args: null, files: [], skipped: [...paths, 'pnpm-lock.yaml'].map((path) => ({ path, reason: 'skipped' })) },
  )

  assert.doesNotMatch(parts.join(''), /secret/)
  assert.match(parts.join(''), /TOKEN=/)
  assert.deepEqual(Object.fromEntries(scope.outside_parts.map(({ path, reason }) => [path, reason])), {
    '.env.local': 'env file',
    'logo.png': 'binary',
    'pnpm-lock.yaml': 'read by the spec lens alone',
  })
})

test('scope.json stays readable in one tool call on a change of many files', () => {
  const files = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`src/module-${i}/index.ts`, 'x\n']))
  commit(files)
  const lenses = Object.fromEntries(['security', 'coherence', 'tests', 'readability'].map((lens) => [lens, Object.keys(files)]))

  split(lenses, { diff_args: null })

  const lines = readFileSync(join(context, 'scope.json'), 'utf8').split('\n')
  assert.ok(Math.max(...lines.map((line) => line.length)) < MAX_READ_LINE_CHARS)
  assert.ok(lines.length < MAX_READ_LINES)
})

test('coverage counts only the parts whose receipt a lens lists, and never prints a receipt', () => {
  commit({ 'src/big.ts': '', 'docs/a.md': '' })
  commit({ 'src/big.ts': numbered('new', 3_000), 'docs/a.md': 'text\n' })
  const { scope, parts } = split({ security: ['src/big.ts'], coherence: ['src/big.ts', 'docs/a.md'] })
  const receipts = parts.map((part) => part.match(/receipt (\w+)/)[1])
  const { security, coherence } = partsByLens(scope)

  report('security', security.map((number) => receipts[number - 1]))
  report('coherence', [...coherence.slice(1).map((number) => receipts[number - 1]), 'deadbeef'])

  const measured = coverage()
  const [securityRow, coherenceRow] = ['security', 'coherence'].map((lens) => measured.lenses.find((row) => row.lens === lens))
  assert.deepEqual(securityRow.lines, { read: 3_000, total: 3_000 })
  assert.deepEqual(coherenceRow.missing_parts, [coherence[0]])
  assert.equal(coherenceRow.unknown_receipts, 1)
  assert.equal(measured.lines.total, 3_001)
  assert.ok(measured.lines.read < 3_001)
  for (const receipt of receipts) assert.ok(!JSON.stringify(measured).includes(receipt))
})

test('a lens that lists no receipts has read nothing', () => {
  commit({ 'a.ts': 'old\n' })
  commit({ 'a.ts': 'new\n' })
  split({ security: ['a.ts'] })

  assert.deepEqual(coverage('security').lenses[0].files, { read: 0, total: 1 })
})

function git(...args) {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false']
  return execFileSync('git', ['-C', checkout, ...identity, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })
}

function commit(files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(checkout, path)), { recursive: true })
    writeFileSync(join(checkout, path), content)
  }
  git('add', '-A')
  git('commit', '-qm', 'change')
}

function split(lenses, overrides = {}) {
  const paths = [...new Set(Object.values(lenses).flat())]
  const scope = {
    checkout,
    base: null,
    diff_args: ['HEAD~1..HEAD'],
    files: paths.map((path) => ({ path, status: 'M', kind: 'source' })),
    skipped: [],
    lenses: { active: Object.entries(lenses).map(([lens, files]) => ({ lens, files })), inactive: [] },
    ...overrides,
  }
  writeFileSync(join(context, 'scope.json'), JSON.stringify(scope))
  run('change_parts.mjs')

  const directory = join(context, 'parts')
  return {
    scope: JSON.parse(readFileSync(join(context, 'scope.json'), 'utf8')),
    parts: readdirSync(directory).sort().map((name) => readFileSync(join(directory, name), 'utf8')),
  }
}

function coverage(lens) {
  return JSON.parse(run('check_coverage.mjs', ...(lens ? ['--lens', lens] : [])))
}

function run(script, ...args) {
  return execFileSync('node', [join(SCRIPTS, script), '--context', context, ...args], { encoding: 'utf8' })
}

function report(lens, receipts) {
  writeFileSync(join(context, `${lens}.md`), `Lens: ${lens} · files judged: 1 of 1\nReceipts: ${receipts.join(', ')}\n`)
}

function numbered(word, count) {
  return Array.from({ length: count }, (_, i) => `${word} ${i}\n`).join('')
}

function mapValues(object, change) {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, change(value)]))
}

function partsByLens(scope) {
  return Object.fromEntries(scope.lenses.active.map(({ lens, parts }) => [lens, parts]))
}

function changedLines(diffs) {
  return diffs.flatMap((diff) => diff.split('\n').filter((line) => /^[+-](?![+-]{2} )/.test(line)))
}

function assertFitsOneRead(part) {
  const lines = part.split('\n')
  assert.ok(Buffer.byteLength(part) <= MAX_READ_BYTES)
  assert.ok(lines.length <= MAX_READ_LINES)
  assert.ok(lines.every((line) => line.length <= MAX_READ_LINE_CHARS))
}

function numstat(part) {
  const [added, removed] = execFileSync('git', ['apply', '--numstat', '-'], { input: part, encoding: 'utf8' }).split('\t')
  return { added: Number(added), removed: Number(removed) }
}

function addedLinesWithNumbers(part) {
  const lines = []
  let newLine = 0
  for (const line of part.split('\n')) {
    const opening = line.match(/^@@ -\S+ \+(\d+)/)
    if (opening) newLine = Number(opening[1])
    else if (newLine > 0 && line.startsWith('+')) lines.push({ newLine: newLine++, text: line.slice(1) })
    else if (newLine > 0 && line.startsWith(' ')) newLine++
  }
  return lines
}
