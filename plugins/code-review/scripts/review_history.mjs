// Where the review history of a branch is kept, and how it is read and written.
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { git, hash } from './change_diffs.mjs'
import { readJson } from './review_context.mjs'

const REPO_HASH_LENGTH = 8

export function storePath(checkout, pullRequest) {
  // An encoded branch name never holds a "#", so no branch can take a pull request's file.
  if (pullRequest) return storeNamed(checkout, `pr#${encodeURIComponent(pullRequest)}`)

  const branch = git(checkout, ['branch', '--show-current']).trim()
  return branch ? branchStorePath(checkout, branch) : null
}

export function branchStorePath(checkout, branch) {
  return storeNamed(checkout, encodeURIComponent(branch))
}

function storeNamed(checkout, name) {
  // Worktrees of one repository share its common directory, and so its history.
  const commonDir = realpathSync(git(checkout, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim())
  const repository = basename(commonDir) === '.git' ? basename(dirname(commonDir)) : basename(commonDir)
  const directory = `${repository}-${hash(commonDir).slice(0, REPO_HASH_LENGTH)}`

  return join(stateRoot(), directory, `${name}.json`)
}

function stateRoot() {
  if (process.env.CODE_REVIEW_STATE_DIR) return process.env.CODE_REVIEW_STATE_DIR
  return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'code-review')
}

export function currentPath(context) {
  return join(context, 'digests.json')
}

export function readCurrent(context) {
  const path = currentPath(context)
  return existsSync(path) ? readJson(path) : null
}

// A damaged history costs one full review and the dismissals it remembered, never the review itself.
export function readEarlier(store) {
  try {
    const state = JSON.parse(readFileSync(store, 'utf8'))
    return state.reads && Array.isArray(state.findings) ? state : null
  } catch {
    return null
  }
}

export function writeState(store, state) {
  mkdirSync(dirname(store), { recursive: true, mode: 0o700 })
  const draft = `${store}.${process.pid}.tmp`
  writeFileSync(draft, JSON.stringify(state), { mode: 0o600 })
  renameSync(draft, store)
}

export function dateOf(timestamp) {
  return timestamp.slice(0, 10)
}
