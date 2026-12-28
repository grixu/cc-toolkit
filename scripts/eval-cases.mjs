#!/usr/bin/env node
// The shared catalogue of eval cases drawn from real work, kept in Cloudflare R2 and never in git.
//
//   pnpm eval:cases sessions [--repo t] [--plugin p] [--skill s] [--text t] [--since d] [--until d]
//   pnpm eval:cases inspect <session id or transcript> [--at <time>]   # plugins, versions, the commit at each skill call
//   pnpm eval:cases add <draft.json> [--redact <hash>]… [--accept <hash>]…
//   pnpm eval:cases list [--plugin p] [--skill s] [--tag t] [--control] [--json] [--version <sha256>]
//   pnpm eval:cases restore <id> <empty dir> [--change] [--sessions <empty dir>] [--version <sha256>]
//   pnpm eval:cases pull [--version <sha256>]
//   pnpm eval:cases remove <id>…                                       # drops the cases and pushes, deleting their files
//   pnpm eval:cases push
//
// A push deletes from R2, and from here, every file that only removed cases named. Older catalogue versions then
// cannot restore those cases.
//
// Everything lives outside the repository, in ~/.cache/cc-toolkit/eval-cases/ (EVAL_CASES_DIR moves it):
// catalogue.json, base.json (the catalogue as last synced) and objects/<sha256>.tar.gz.
//
// A draft is a catalogue entry that names local files instead of objects:
//   { "title", "source": { "kind", "repo", "remote", "branch", "pr" },
//     "snapshot": { "clone": "/path/to/clone", "commit", "evidence", "dirty", "head": "<optional outcome commit>" },
//     "sessions": [{ "transcript": "/path.jsonl", "role": "main" }], "plugins": <optional, read from the transcripts>,
//     "fits": [{ "plugin", "skill", "use" }], "traits": { "languages", "area", "changeType", "tags" }, "sets", "notes" }
//
// `list --control` keeps the pull requests that no set has tuned on, at any commit; with --plugin, no set of that plugin.
//
// `add` scans everything it packs, and the entry, with gitleaks and stops on a finding. It names each secret by a hash, never by value:
// --redact replaces it in the packed copy, --accept keeps it.
// Needs tar, git and gitleaks; pull, push and a first restore also need the aws CLI and the R2 keys.
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { controls, entryErrors, findDuplicate } from './lib/catalogue.mjs'
import { objects } from './lib/r2.mjs'
import { syncPull, syncPush } from './lib/sync.mjs'
import { facts, sidecar, transcripts } from './lib/transcripts.mjs'

const DIR = process.env.EVAL_CASES_DIR ?? join(homedir(), '.cache/cc-toolkit/eval-cases')
const GITLEAKS_CONFIG = join(import.meta.dirname, 'gitleaks-eval-cases.toml')
const REDACTED = '[REDACTED]'

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 30, ...opts })
  if (res.error) throw res.error
  if (res.status !== 0) throw new Error(`${cmd} ${args.slice(0, 6).join(' ')} failed: ${(res.stderr ?? '').toString().trim()}`)
  return res.stdout
}
const git = (dir, ...args) => run('git', ['-C', dir, ...args]).trim()
const tryGit = (dir, ...args) => {
  const res = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
  return res.status === 0 ? res.stdout.trim() : null
}

function catalogue(version) {
  if (!version) {
    const file = join(DIR, 'catalogue.json')
    return existsSync(file) ? readJson(file) : { schema: 1, cases: [] }
  }
  if (!/^[0-9a-f]{64}$/.test(version)) throw new Error('--version takes the full sha256 a push printed')
  const file = join(DIR, 'catalogue', `${version}.json`)
  if (!existsSync(file)) fetchObject(`catalogue/${version}.json`, version)
  return readJson(file)
}

function fetchObject(name, hash) {
  const file = join(DIR, name)
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.part`
  if (objects.get(`eval-cases/${name}`, tmp) === null) throw new Error(`${name} is not in R2`)
  if (sha256(readFileSync(tmp)) !== hash) {
    rmSync(tmp)
    throw new Error(`hash mismatch for ${name}`)
  }
  renameSync(tmp, file)
}

// A worktree is often gone by the time its session is collected, but its commits stay in a clone beside it.
function findClone(cwd, commit) {
  const has = (dir) => tryGit(dir, 'cat-file', '-e', `${commit}^{commit}`) !== null
  if (existsSync(cwd) && has(cwd)) return git(cwd, 'rev-parse', '--show-toplevel')
  for (let dir = dirname(cwd); dir.startsWith(homedir()) && dir !== homedir(); dir = dirname(dir)) {
    if (!existsSync(dir)) continue
    const found = readdirSync(dir).map((e) => join(dir, e)).find((d) => existsSync(join(d, '.git')) && has(d))
    if (found) return found
  }
  return null
}

const findTranscript = (id) => {
  if (existsSync(id)) return resolve(id)
  const found = transcripts().filter((f) => f.split('/').at(-1).startsWith(id))
  if (found.length !== 1) throw new Error(`${found.length} sessions start with ${id}`)
  return found[0]
}

// An https remote can carry a token.
const withoutCredentials = (url) => url?.replace(/\/\/[^/@]+@/, '//') ?? null

const local = (time) => (time ? time.slice(0, 16).replace('T', ' ') : '-')

function sessions(opts) {
  const includes = (a, b) => a?.toLowerCase().includes(b.toLowerCase())
  const rows = transcripts()
    .map(facts)
    .filter((s) => !opts.repo || includes(s.cwd, opts.repo))
    .filter((s) => !opts.plugin || s.plugins.some((p) => p.name === opts.plugin))
    .filter((s) => !opts.skill || s.skills.some((k) => k.name === opts.skill || k.name.endsWith(`:${opts.skill}`)))
    .filter((s) => !opts.text || s.prompts.some((p) => includes(p, opts.text)))
    .filter((s) => (!opts.since || s.endedAt >= opts.since) && (!opts.until || s.startedAt <= opts.until))
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))
  for (const s of rows) {
    const plugins = s.plugins.map((p) => `${p.name}@${p.version ?? '?'}`).join(' ') || 'no plugins'
    console.log(`${s.id}  ${local(s.startedAt)} → ${local(s.endedAt)}${s.headless ? '  [headless]' : ''}`)
    console.log(`  ${s.cwd} (${s.branch ?? 'no branch'})  ${plugins}`)
    console.log(`  ${(s.prompts[0] ?? '').replace(/\s+/g, ' ').slice(0, 140)}`)
  }
  console.log(`${rows.length} sessions`)
}

// Every way to learn which commit was checked out at `at`, strongest first. A move of HEAD that printed no commit
// (a checkout, a pull) makes the first candidate doubtful, so those commands are returned beside it.
function commitCandidates(s, at) {
  const candidates = []
  const add = (evidence, commit, note) => {
    const clone = commit && findClone(s.cwd, commit)
    candidates.push({ evidence, commit: clone ? git(clone, 'rev-parse', `${commit}^{commit}`) : commit, clone, ...(note && { note }) })
  }
  const made = s.commits.filter((c) => c.at < at).at(-1)
  const headMoves = s.headMoves.filter((m) => m.at < at && !(made && m.at <= made.at))
  const doubt = headMoves.length ? `; ${headMoves.length} later git commands may have moved HEAD, see headMoves` : ''
  if (made) add('transcript', made.sha, `last commit the transcript shows before this time, on ${made.branch}${doubt}`)
  else if (s.startCommit) add('session-start', s.startCommit, `checked out when the session started${doubt}`)

  if (existsSync(s.cwd)) {
    const res = spawnSync('git', ['-C', s.cwd, 'rev-parse', `HEAD@{${at}}`], { encoding: 'utf8' })
    if (res.status === 0 && !/only goes back/.test(res.stderr)) add('reflog', res.stdout.trim())
  }
  const clone = candidates.find((c) => c.clone)?.clone ?? (existsSync(s.cwd) ? tryGit(s.cwd, 'rev-parse', '--show-toplevel') : null)
  const ref = clone && [s.branch, `origin/${s.branch}`].find((r) => r && tryGit(clone, 'rev-parse', '--verify', '--quiet', `${r}^{commit}`))
  if (ref) add('by-date', tryGit(clone, 'rev-list', '-1', `--before=${at}`, ref), `a guess: last commit on ${ref} before this time`)
  return { at, candidates, headMoves }
}

function inspect([id], opts) {
  if (!id) throw new Error('inspect needs a session id or a transcript path')
  const s = facts(findTranscript(id))
  const { commits, headMoves, prompts, skills, ...rest } = s
  const calls = opts.at ? [{ name: '--at', at: new Date(opts.at).toISOString() }] : skills
  const clone = commitCandidates(s, s.endedAt).candidates.find((c) => c.clone)?.clone
  console.log(
    JSON.stringify(
      {
        ...rest,
        remote: clone ? withoutCredentials(tryGit(clone, 'remote', 'get-url', 'origin')) : null,
        firstPrompts: prompts.slice(0, 5).map((p) => p.slice(0, 600)),
        calls: calls.map((c) => ({ skill: c.name, ...commitCandidates(s, c.at) })),
      },
      null,
      2,
    ),
  )
}

function leaks(dir) {
  const args = ['dir', dir, '--config', GITLEAKS_CONFIG, '--no-banner', '--log-level', 'error', '--ignore-gitleaks-allow', '--exit-code', '3']
  const res = spawnSync('gitleaks', [...args, '--report-format', 'json', '--report-path', '-'], { encoding: 'utf8', maxBuffer: 1 << 30 })
  if (res.error?.code === 'ENOENT') throw new Error('gitleaks is not installed: https://github.com/gitleaks/gitleaks#installing')
  // gitleaks exits 1 on its own errors, so findings get a code of their own.
  if (res.error || ![0, 3].includes(res.status)) throw new Error(`gitleaks failed: ${res.error?.message ?? res.stderr}`)
  const found = new Map()
  for (const f of JSON.parse(res.stdout || '[]')) {
    const hash = sha256(f.Secret).slice(0, 12)
    const hit = found.get(hash) ?? { hash, rule: f.RuleID, secret: f.Secret, places: [] }
    hit.places.push(`${f.File.slice(dir.length + 1)}:${f.StartLine}`)
    found.set(hash, hit)
  }
  return [...found.values()]
}

function redact(stage, hits) {
  const files = new Set(hits.flatMap((h) => h.places.map((p) => p.slice(0, p.lastIndexOf(':')))))
  for (const file of files) {
    // latin1 maps every byte to one character, so the rest of a binary file survives the rewrite.
    let data = readFileSync(join(stage, file), 'latin1')
    for (const h of hits) data = data.replaceAll(Buffer.from(h.secret).toString('latin1'), REDACTED)
    writeFileSync(join(stage, file), data, 'latin1')
  }
}

// Returns false, after listing what is left, while any secret has no decision.
function clearLeaks(stage, { redact: toRedact = [], accept = [] }) {
  const marked = leaks(stage).filter((h) => toRedact.includes(h.hash))
  if (marked.length) redact(stage, marked)
  const left = leaks(stage).filter((h) => !accept.includes(h.hash))
  if (!left.length) return true
  console.error(`gitleaks found ${left.length} possible secrets; nothing was added. Run again with --redact or --accept for each:`)
  for (const h of left) {
    console.error(`  ${h.hash}  ${h.rule}, ${h.secret.length} characters, ${h.places.length} places, first ${h.places[0]}`)
  }
  return false
}

function pack(stageDir) {
  const tmp = join(DIR, `pack-${randomBytes(4).toString('hex')}.tar.gz`)
  run('tar', ['-czf', tmp, '-C', stageDir, '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } })
  const name = `objects/${sha256(readFileSync(tmp))}.tar.gz`
  mkdirSync(join(DIR, 'objects'), { recursive: true })
  renameSync(tmp, join(DIR, name))
  return name
}

function unpack(name, dir) {
  if (!existsSync(join(DIR, name))) fetchObject(name, name.match(/[0-9a-f]{64}/)[0])
  run('tar', ['-xzf', join(DIR, name), '-C', dir])
}

function stageSnapshot(clone, commit, dir) {
  mkdirSync(dir)
  const tarball = `${dir}.tar`
  git(clone, 'archive', '--format=tar', '-o', tarball, commit)
  run('tar', ['-xf', tarball, '-C', dir])
  rmSync(tarball)
  const listed = git(clone, '-c', 'core.quotePath=false', 'ls-tree', '-r', commit).split('\n').filter(Boolean)
  return listed
    .map((line) => line.split('\t'))
    .filter(([meta, path]) => meta.startsWith('160000') || !lstatSync(join(dir, path), { throwIfNoEntry: false }))
    .map(([, path]) => path)
}

function stageChange(clone, commit, head, dir) {
  mkdirSync(dir)
  writeFileSync(join(dir, 'change.patch'), spawnSync('git', ['-C', clone, 'diff', '--binary', '--no-ext-diff', '--no-textconv', commit, head], { maxBuffer: 1 << 30 }).stdout)
  writeFileSync(join(dir, 'commits.txt'), `${git(clone, 'log', '--reverse', '--format=%H%n%B', `${commit}..${head}`)}\n`)
  const stat = git(clone, 'diff', '--numstat', commit, head).split('\n').filter(Boolean).map((l) => l.split('\t'))
  return { files: stat.length, lines: stat.reduce((n, [a, d]) => n + (Number(a) || 0) + (Number(d) || 0), 0) }
}

function add([file], opts) {
  if (!file) throw new Error('add needs a draft file')
  const draft = readJson(file)
  const current = catalogue()
  const { clone, head, ...snapshot } = draft.snapshot
  const full = (ref) => git(clone, 'rev-parse', '--verify', `${ref}^{commit}`)
  const commit = full(snapshot.commit)
  const change = head ? { head: full(head) } : undefined
  const logs = (draft.sessions ?? []).map((s) => ({ ...facts(s.transcript), role: s.role }))

  const entry = {
    id: `c-${randomBytes(4).toString('hex')}`,
    addedAt: new Date().toISOString(),
    title: draft.title,
    source: { ...draft.source, remote: withoutCredentials(draft.source?.remote) },
    snapshot: { ...snapshot, commit, tree: git(clone, 'rev-parse', `${commit}^{tree}`), file: null, ...(change && { change: { ...change, file: null } }) },
    sessions: logs.map(({ id, role, startedAt, endedAt, claudeCode, models }) => ({ id, file: null, role, startedAt, endedAt, claudeCode, models })),
    plugins: draft.plugins ?? mergePlugins(logs.flatMap((l) => l.plugins)),
    fits: draft.fits,
    traits: draft.traits,
    sets: draft.sets ?? [],
    notes: draft.notes ?? '',
  }
  // Files are filled in only after packing, so the check for a missing one waits until then.
  const errors = entryErrors({ ...entry, snapshot: { ...entry.snapshot, file: `objects/${'0'.repeat(64)}.tar.gz` } })
  if (errors.length) throw new Error(`the draft is not a valid case:\n  ${errors.join('\n  ')}`)
  const twin = findDuplicate(current.cases, entry)
  if (twin) throw new Error(`already in the catalogue as ${twin.id}: ${twin.title}`)

  mkdirSync(DIR, { recursive: true, mode: 0o700 })
  const stage = mkdtempSync(join(DIR, 'stage-'))
  try {
    // One snapshot serves every case on the same commit.
    const known = current.cases.find((c) => c.source.repo === entry.source.repo && c.snapshot.commit === commit && c.snapshot.file)
    const absent = known ? [] : stageSnapshot(clone, commit, join(stage, 'snapshot'))
    if (change) entry.traits = { ...entry.traits, size: stageChange(clone, commit, change.head, join(stage, 'change')) }
    for (const l of logs) {
      mkdirSync(join(stage, l.id))
      cpSync(l.transcript, join(stage, l.id, `${l.id}.jsonl`))
      if (existsSync(sidecar(l.transcript))) cpSync(sidecar(l.transcript), join(stage, l.id, l.id), { recursive: true })
    }
    // The entry is uploaded too, and its title and notes are free text.
    const written = join(stage, 'entry.json')
    writeFileSync(written, JSON.stringify(entry, null, 2))
    if (!clearLeaks(stage, opts)) {
      process.exitCode = 3
      return
    }
    Object.assign(entry, readJson(written))
    entry.snapshot.file = known?.snapshot.file ?? pack(join(stage, 'snapshot'))
    if (change) entry.snapshot.change.file = pack(join(stage, 'change'))
    for (const s of entry.sessions) s.file = pack(join(stage, s.id))
    if (absent.length) entry.notes = `${entry.notes}\nNot in the snapshot: ${absent.join(', ')}`.trim()
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
  writeFileSync(join(DIR, 'catalogue.json'), JSON.stringify({ schema: 1, cases: [...current.cases, entry] }, null, 2) + '\n')
  console.log(JSON.stringify(entry, null, 2))
}

function mergePlugins(list) {
  const merged = new Map()
  for (const p of list) {
    const key = `${p.name}@${p.version}`
    const skills = new Set([...(merged.get(key)?.skills ?? []), ...p.skills])
    merged.set(key, { ...p, skills: [...skills].sort() })
  }
  return [...merged.values()]
}

function list(opts) {
  const { cases } = catalogue(opts.version)
  const clean = new Set(opts.control ? controls(cases, opts.plugin) : cases)
  const rows = cases
    .filter((c) => !opts.plugin || c.fits.some((f) => f.plugin === opts.plugin))
    .filter((c) => !opts.skill || c.fits.some((f) => f.skill === opts.skill))
    .filter((c) => !opts.tag || c.traits.tags.includes(opts.tag))
    .filter((c) => clean.has(c))
  if (opts.json) return console.log(JSON.stringify(rows, null, 2))
  for (const c of rows) {
    const fits = c.fits.map((f) => (f.skill ? `${f.plugin}:${f.skill}` : f.plugin)).join(' ')
    const sets = c.sets.map((s) => `${s.set} (${s.role})`).join(', ')
    console.log(`${c.id}  ${c.source.repo}@${c.snapshot.commit.slice(0, 9)}  ${c.traits.changeType}  [${c.traits.tags.join(', ')}]\n  ${c.title}\n  fits ${fits}${sets && `; in ${sets}`}`)
  }
  console.log(`${rows.length} of ${cases.length} cases`)
}

function emptyDir(path) {
  if (existsSync(path) && readdirSync(path).length) throw new Error(`${path} is not empty`)
  mkdirSync(path, { recursive: true })
  return resolve(path)
}

function restore([id, target], opts) {
  if (!id || !target) throw new Error('restore needs a case id and an empty folder')
  const entry = catalogue(opts.version).cases.find((c) => c.id === id)
  if (!entry) throw new Error(`no case ${id}; try pull`)
  const { snapshot } = entry
  if (!snapshot.file) throw new Error(`${id} has no snapshot of its own; its data is in ${entry.sets.map((s) => `${s.set}: ${s.path}`).join(', ')}`)
  if (opts.change && !snapshot.change?.file) throw new Error(`${id} has no change`)

  const dir = emptyDir(target)
  unpack(snapshot.file, dir)
  const identity = ['-c', 'user.name=eval', '-c', 'user.email=eval@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null']
  const commit = (message) => git(dir, ...identity, 'commit', '--quiet', '--allow-empty', '-m', message)
  git(dir, 'init', '--quiet', '-b', 'main')
  git(dir, 'add', '--all', '--force')
  commit('base')
  const exact = git(dir, 'rev-parse', 'HEAD^{tree}') === snapshot.tree
  console.log(`${id} → ${dir}, ${exact ? 'identical to the original commit' : 'differs from the original commit (see its notes, or a redaction)'}`)

  if (opts.change) {
    const tmp = mkdtempSync(join(DIR, 'change-'))
    try {
      unpack(snapshot.change.file, tmp)
      git(dir, 'apply', '--index', '--binary', join(tmp, 'change.patch'))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
    commit('change')
  }
  if (opts.sessions) {
    const out = emptyDir(opts.sessions)
    for (const s of entry.sessions.filter((x) => x.file)) unpack(s.file, out)
  }
}

function push() {
  const { hash, uploaded, removed, cases } = syncPush(DIR, objects)
  console.log(`pushed catalogue ${hash}: ${cases} cases, ${uploaded} new files, ${removed} files deleted`)
}

function remove(ids) {
  if (!ids.length) throw new Error('name the case ids to remove')
  const cat = syncPull(DIR, objects)
  const missing = ids.filter((id) => !cat.cases.some((c) => c.id === id))
  if (missing.length) throw new Error(`not in the catalogue: ${missing.join(', ')}`)
  cat.cases = cat.cases.filter((c) => !ids.includes(c.id))
  writeFileSync(join(DIR, 'catalogue.json'), JSON.stringify(cat, null, 2) + '\n')
  push()
}

const strings = (...names) => Object.fromEntries(names.map((n) => [n, { type: 'string' }]))
const flags = (...names) => Object.fromEntries(names.map((n) => [n, { type: 'boolean' }]))
const many = (...names) => Object.fromEntries(names.map((n) => [n, { type: 'string', multiple: true }]))

const COMMANDS = {
  sessions: { options: strings('repo', 'plugin', 'skill', 'text', 'since', 'until'), run: (_, o) => sessions(o) },
  inspect: { options: strings('at'), run: inspect },
  add: { options: many('redact', 'accept'), run: add },
  list: { options: { ...strings('plugin', 'skill', 'tag', 'version'), ...flags('control', 'json') }, run: (_, o) => list(o) },
  restore: { options: { ...strings('sessions', 'version'), ...flags('change') }, run: restore },
  pull: {
    options: strings('version'),
    run(_, o) {
      const { cases } = o.version ? catalogue(o.version) : syncPull(DIR, objects)
      console.log(`${cases.length} cases in ${DIR}`)
    },
  },
  remove: { options: {}, run: remove },
  push: { options: {}, run: () => push() },
}

const [name, ...rest] = process.argv.slice(2)
const command = COMMANDS[name]
try {
  if (!command) throw new Error(`usage: eval-cases.mjs ${Object.keys(COMMANDS).join('|')}; the script's header describes each`)
  const { values, positionals } = parseArgs({ args: rest, options: command.options, allowPositionals: true })
  command.run(positionals, values)
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
}
