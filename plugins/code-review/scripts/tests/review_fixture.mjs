// A temporary repository and context directory for one test, and the scripts run on them.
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
    remove: () => rmSync(root, { recursive: true, force: true }),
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
