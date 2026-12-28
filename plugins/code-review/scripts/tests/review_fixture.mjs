import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..')
const PATH = process.env.PATH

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
    answerGh: (answers) => installGh(join(root, 'bin'), answers),
    remove() {
      process.env.PATH = PATH
      rmSync(root, { recursive: true, force: true })
    },
  }
}

// The first answer whose `to` the command line holds is given: `out` printed, `files` written to `--dir`, or a failure.
function installGh(bin, answers) {
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}
const { writeFileSync } = require('node:fs')
const args = process.argv.slice(2)
const { out = '', files = {}, exit = 0, error = '' } = ${JSON.stringify(answers)}.find(({ to }) => args.join(' ').includes(to)) ?? { exit: 1 }
for (const [name, text] of Object.entries(files)) writeFileSync(args[args.indexOf('--dir') + 1] + '/' + name, text)
console.error(error)
process.stdout.write(typeof out === 'string' ? out : JSON.stringify(out))
process.exitCode = exit
`)
  chmodSync(join(bin, 'gh'), 0o755)
  process.env.PATH = bin + delimiter + PATH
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
