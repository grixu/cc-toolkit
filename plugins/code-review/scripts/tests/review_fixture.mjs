import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..')

export function createReview() {
  const root = mkdtempSync(join(tmpdir(), 'code-review-'))
  const checkout = join(root, 'repo')
  const context = join(root, 'context')
  mkdirSync(checkout)
  mkdirSync(context)

  const git = (...args) => gitIn(checkout, args)
  git('init', '-q', '-b', 'main')

  return {
    root,
    checkout,
    context,
    git,
    run: (script, ...args) => runScript(script, context, args),
    write: (files) => writeFiles(checkout, files),
    commit(files) {
      writeFiles(checkout, files)
      git('add', '-A')
      git('commit', '-qm', 'change')
    },
    writeScope: (lenses, overrides) => writeFileSync(join(context, 'scope.json'), JSON.stringify({ checkout, ...scopeOf(lenses), ...overrides })),
    writeLensOutput: (lens, receipts, judged = '1 of 1') =>
      writeFileSync(join(context, `${lens}.md`), `Lens: ${lens} · files judged: ${judged}\nReceipts: ${receipts.join(', ')}\n`),
    remove: () => rmSync(root, { recursive: true, force: true }),
  }
}

function scopeOf(lenses) {
  const paths = [...new Set(Object.values(lenses).flat())]
  return {
    base: 'e8f623b',
    base_ref: 'main',
    diff_args: ['main...HEAD'],
    files: paths.map((path) => ({ path, status: 'M', kind: 'source' })),
    skipped: [],
    spec: null,
    spec_focus: null,
    hookify: null,
    lenses: { active: Object.entries(lenses).map(([lens, files]) => ({ lens, files })), inactive: [] },
  }
}

function gitIn(checkout, args) {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false']
  return execFileSync('git', ['-C', checkout, ...identity, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })
}

function runScript(script, context, args) {
  return execFileSync('node', [join(SCRIPTS, script), '--context', context, ...args], { encoding: 'utf8' })
}

function writeFiles(checkout, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(checkout, path)), { recursive: true })
    writeFileSync(join(checkout, path), content)
  }
}
