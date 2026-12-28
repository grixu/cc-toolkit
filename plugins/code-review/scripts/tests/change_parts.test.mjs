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

test('a part of short lines stops at the line limit of one read', () => {
  commit({ 'src/short.ts': '' })
  commit({ 'src/short.ts': 'x\n'.repeat(3_000) })

  const { parts } = split({ security: ['src/short.ts'] })

  parts.forEach(assertFitsOneRead)
  assert.equal(changedLines(parts).length, 3_000)
})

test('every split part is a diff git can read, with line numbers of the real file', () => {
  const before = Array.from({ length: 4_000 }, (_, i) => `line ${i + 1} with some text to fill the row`)
  const after = before.map((line, i) => (i % 3 === 0 ? line.toUpperCase() : line))
  commit({ 'src/big.ts': before.join('\n') + '\n' })
  commit({ 'src/big.ts': after.join('\n') + '\n' })

  const { parts } = split({ security: ['src/big.ts'] })

  assert.ok(parts.length > 1)
  assert.equal(parts.map(addedByGit).reduce((sum, added) => sum + added, 0), 1_334)
  for (const { number, text } of parts.flatMap((part) => numberedSide(part, '+'))) assert.equal(after[number - 1], text)
  for (const { number, text } of parts.flatMap((part) => numberedSide(part, '-'))) assert.equal(before[number - 1], text)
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

test('a small group joins the part before it, so three small files with different lenses stay in two parts', () => {
  commit({ 'src/a.ts': '', 'src/a.test.ts': '', 'docs/a.md': '' })
  commit({ 'src/a.ts': numbered('a line of source', 600), 'src/a.test.ts': numbered('a test line', 300), 'docs/a.md': numbered('prose', 40) })

  const { scope } = split({
    security: ['src/a.ts', 'src/a.test.ts'],
    readability: ['src/a.ts'],
    coherence: ['src/a.ts', 'src/a.test.ts', 'docs/a.md'],
  })

  assert.equal(scope.parts, 2)
})

test('each renamed file shows only the lines that changed', () => {
  commit({ 'src/a-old.ts': numbered('same', 50), 'src/b.ts': 'old\n', 'src/c-old.ts': numbered('other', 50) })
  git('mv', 'src/a-old.ts', 'src/a-new.ts')
  git('mv', 'src/c-old.ts', 'src/c-new.ts')
  commit({ 'src/a-new.ts': numbered('same', 50) + 'more\n', 'src/b.ts': 'new\n', 'src/c-new.ts': numbered('other', 50) + 'more\n' })

  const { scope, parts } = split({ security: ['src/a-new.ts', 'src/b.ts', 'src/c-new.ts'] })

  assert.match(parts[0], /rename from src\/a-old\.ts/)
  assert.match(parts[0], /rename from src\/c-old\.ts/)
  assert.deepEqual(scope.files.map(({ added, removed }) => [added, removed]), [[1, 0], [1, 1], [1, 0]])
})

test('a deleted file shows its removed lines', () => {
  commit({ 'src/gone.ts': 'guard()\n' })
  git('rm', '-q', 'src/gone.ts')
  git('commit', '-qm', 'remove')

  const { parts } = split({ regressions: ['src/gone.ts'] })

  assert.match(parts[0], /^@@ -1,1 \+0,0 @@$/m)
  assert.match(parts[0], /^-guard\(\)$/m)
})

test('a named file and a link read as added lines when the review has no diff', () => {
  writeFileSync(join(checkout, 'new.ts'), 'one\ntwo')
  symlinkSync('/etc/hosts', join(checkout, 'link'))

  const { scope, parts } = split({ security: ['new.ts', 'link'] }, { diff_args: null })

  assert.match(parts[0], /@@ -0,0 \+1,2 @@\n\+one\n\+two\n\\ No newline/)
  assert.match(parts[0], /^\+\/etc\/hosts$/m)
  assert.deepEqual(scope.files.map((file) => file.added), [2, 1])
})

test('an untracked file beside a tracked change reads as added lines, whether judged or skipped', () => {
  commit({ 'src/a.ts': 'old\n' })
  writeFileSync(join(checkout, 'src/a.ts'), 'new\n')
  writeFileSync(join(checkout, 'new.ts'), 'judged\n')
  writeFileSync(join(checkout, 'README.md'), 'skipped\n')

  const { scope, parts } = split(
    { coherence: ['src/a.ts', 'new.ts', 'README.md'] },
    {
      diff_args: ['HEAD'],
      files: [{ path: 'src/a.ts' }, { path: 'new.ts', untracked: true }],
      skipped: [{ path: 'README.md', reason: 'documentation' }],
    },
  )

  assert.match(parts.join(''), /^\+judged$/m)
  assert.match(parts.join(''), /^\+skipped$/m)
  assert.deepEqual(scope.outside_parts, [])
})

test('a link that replaces a tracked directory shows its own line, never the secrets of a file it replaced', () => {
  commit({ 'config/.env': 'TOKEN=hunter2\n', 'src/a.ts': '1\n' })
  rmSync(join(checkout, 'config'), { recursive: true })
  symlinkSync('src', join(checkout, 'config'))

  const { scope, parts } = split({ security: ['config'] }, { diff_args: ['HEAD'], files: [{ path: 'config', untracked: true }] })

  assert.ok(!parts.join('').includes('hunter2'))
  assert.deepEqual(changedLines(parts), ['+src'])
  assert.deepEqual([scope.files[0].added, scope.files[0].removed], [1, 0])
})

test('a file the branch deleted reads as removed even when a copy is left in the working tree', () => {
  commit({ 'src/gone.ts': 'guard()\n' })
  git('rm', '-q', '--cached', 'src/gone.ts')
  git('commit', '-qm', 'remove')

  const { parts } = split({ regressions: ['src/gone.ts'] })

  assert.deepEqual(changedLines(parts), ['-guard()'])
})

test('a file that became a link shows both the deleted lines and the new target', () => {
  commit({ 'config.ts': 'one\ntwo\n' })
  rmSync(join(checkout, 'config.ts'))
  symlinkSync('shared/config.ts', join(checkout, 'config.ts'))
  commit({})

  const { scope, parts } = split({ regressions: ['config.ts'] })

  assert.deepEqual(changedLines(parts), changedLines([git('diff', 'HEAD~1..HEAD')]))
  assert.deepEqual([scope.files[0].added, scope.files[0].removed], [1, 2])
})

test('a file replaced by a directory of the same name keeps each path to its own lines', () => {
  commit({ hooks: 'old hook\n' })
  rmSync(join(checkout, 'hooks'))
  commit({ 'hooks/index.ts': 'new hook\n' })

  const { scope, parts } = split({ regressions: ['hooks', 'hooks/index.ts'] })

  assert.deepEqual(changedLines(parts).sort(), ['+new hook', '-old hook'])
  assert.deepEqual(scope.files.map(({ added, removed }) => [added, removed]), [[0, 1], [1, 0]])
})

test('a real env file renamed to a template never shows the secrets it held', () => {
  const settings = Array.from({ length: 20 }, (_, i) => `SETTING_${i}=on\n`).join('')
  commit({ '.env': settings + 'TOKEN=secret\n' })
  rmSync(join(checkout, '.env'))
  commit({ '.env.example': settings + 'TOKEN=\n' })

  const { parts } = split({ security: ['.env.example'] })

  assert.match(parts.join(''), /^\+TOKEN=$/m)
  assert.doesNotMatch(parts.join(''), /secret/)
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

test('a long line of emoji is wrapped between characters', () => {
  commit({ 'a.ts': '' })
  commit({ 'a.ts': '😀'.repeat(2_000) + '\n' })

  const { parts } = split({ security: ['a.ts'] })

  parts.forEach(assertFitsOneRead)
  assert.equal(parts.join('').match(/😀/g).length, 2_000)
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

test('an external review gets no parts and no coverage row', () => {
  commit({ 'a.ts': 'old\n' })
  commit({ 'a.ts': 'new\n' })

  const { scope } = split({ security: ['a.ts'], codex: ['a.ts'] })

  assert.deepEqual(partsByLens(scope), { security: [1], codex: undefined })
  assert.deepEqual(coverage().lenses.map(({ lens }) => lens), ['security'])
})

test('coverage counts only the parts whose receipt a lens lists, and never prints a receipt', () => {
  commit({ 'src/big.ts': '', 'docs/a.md': '' })
  commit({ 'src/big.ts': numbered('new', 3_000), 'docs/a.md': 'text\n' })
  const { scope, parts } = split({ security: ['src/big.ts'], coherence: ['src/big.ts', 'docs/a.md'] })
  const receipts = parts.map((part) => part.match(/receipt (\w+)/)[1])
  const { security, coherence } = partsByLens(scope)

  report('security', security.map((number) => receipts[number - 1]))
  const [missed, ...received] = coherence.filter((number) => security.includes(number))
  const ownAlone = coherence.filter((number) => !security.includes(number))
  report('coherence', [...[...received, ...ownAlone].map((number) => receipts[number - 1]), 'deadbeef'])

  const measured = coverage()
  const [securityRow, coherenceRow] = ['security', 'coherence'].map((lens) => measured.lenses.find((row) => row.lens === lens))
  assert.deepEqual(securityRow.lines, { read: 3_000, total: 3_000 })
  assert.deepEqual(coherenceRow.missing_parts, [missed])
  assert.deepEqual(coherenceRow.files, { read: 1, total: 2 })
  assert.equal(coherenceRow.unknown_receipts, 1)
  assert.equal(measured.lines.total, 3_001)
  assert.equal(measured.lines.read, 3_001 - changedLines([parts[missed - 1]]).length)
  assert.deepEqual(coverage('security').lenses, [securityRow])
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

function addedByGit(part) {
  const [added] = execFileSync('git', ['apply', '--numstat', '-'], { input: part, encoding: 'utf8' }).split('\t')
  return Number(added)
}

function numberedSide(part, sign) {
  const lines = []
  let next = 0
  for (const line of part.split('\n')) {
    const opening = line.match(/^@@ -(\d+)\S* \+(\d+)/)
    if (opening) next = Number(sign === '-' ? opening[1] : opening[2])
    else if (next > 0 && (line[0] === sign || line[0] === ' ')) lines.push({ number: next++, text: line.slice(1) })
  }
  return lines
}
