import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { controls, entryErrors, findDuplicate, merge } from './catalogue.mjs'
import { syncPull, syncPush } from './sync.mjs'
import { facts } from './transcripts.mjs'

const FILE = `objects/${'a'.repeat(64)}.tar.gz`
const entry = (over = {}) => ({
  id: 'c-00000001',
  title: 'a case',
  source: { kind: 'session', repo: 'acme/shop' },
  snapshot: { commit: 'b'.repeat(40), evidence: 'session-start', dirty: false, file: FILE },
  sessions: [{ id: 's1', role: 'main', file: null }],
  plugins: [{ name: 'code-review', version: null, skills: [] }],
  fits: [{ plugin: 'code-review', use: 'reviewing a refactor' }],
  traits: { languages: ['typescript'], area: ['backend'], tags: [], changeType: 'refactor' },
  sets: [],
  ...over,
})
const cat = (...cases) => ({ schema: 1, cases })
const tmp = () => mkdtempSync(join(tmpdir(), 'eval-cases-'))

test('a complete entry is valid and each broken field is named', () => {
  assert.deepEqual(entryErrors(entry()), [])
  const broken = entry({ id: 'readable-name', fits: [], traits: { ...entry().traits, changeType: 'misc' } })
  assert.deepEqual(entryErrors(broken).map((e) => e.split(':')[0]), ['id', 'fits', 'traits.changeType'])
})

test('a case without a snapshot must point into an older set', () => {
  const bare = entry({ snapshot: { ...entry().snapshot, file: null } })
  assert.equal(entryErrors(bare).length, 1)
  assert.deepEqual(entryErrors({ ...bare, sets: [{ set: 'x/y', path: 'p', role: 'tuning', label: 'owner' }] }), [])
})

test('the same commit counts as a duplicate only for the same main session', () => {
  const known = [entry()]
  assert.equal(findDuplicate(known, entry({ id: 'c-00000002' })), known[0])
  assert.equal(findDuplicate(known, entry({ id: 'c-00000002', sessions: [{ id: 's2', role: 'main', file: null }] })), undefined)
})

test('tuning on one commit of a pull request spoils its other commits, but only for the same plugin', () => {
  const on = (id, pr, ...sets) => entry({ id, source: { kind: 'pr', repo: 'acme/shop', pr }, sets: sets.map(([set, role]) => ({ set, role })) })
  const cases = [
    on('c-0000000a', 7, ['code-review/x', 'tuning']),
    on('c-0000000b', 7, ['code-review/y', 'control']),
    on('c-0000000c', 8, ['code-review/y', 'control'], ['dev-kit/z', 'tuning']),
    on('c-0000000d', 9),
  ]
  const ids = (plugin) => controls(cases, plugin).map((c) => c.id)
  assert.deepEqual(ids(), [])
  assert.deepEqual(ids('code-review'), ['c-0000000c'])
})

test('merge keeps additions from both sides, honours deletions and refuses a double edit', () => {
  const [a, b, c] = ['c-0000000a', 'c-0000000b', 'c-0000000c'].map((id) => entry({ id }))
  assert.deepEqual(merge(cat(a), cat(a, b), cat(a, c)).cases.map((x) => x.id).sort(), [a.id, b.id, c.id])
  assert.deepEqual(merge(cat(a, b), cat(a), cat(a, b)).cases, [a])
  assert.deepEqual(merge(cat(a, b), cat(a, b), cat(a)).cases, [a])
  assert.throws(() => merge(cat(a), cat({ ...a, title: 'mine' }), cat({ ...a, title: 'theirs' })), /c-0000000a/)
})

function bucket() {
  const root = tmp()
  const tags = new Map()
  const at = (key) => join(root, key)
  return {
    puts: [],
    beforeCatalogue: null,
    get(key, file) {
      if (!existsSync(at(key))) return null
      copyFileSync(at(key), file)
      return tags.get(key)
    },
    exists: (key) => existsSync(at(key)),
    delete: (key) => rmSync(at(key), { force: true }),
    put(key, file, { expect } = {}) {
      if (key.endsWith('/catalogue.json')) {
        const hook = this.beforeCatalogue
        this.beforeCatalogue = null
        hook?.()
      }
      if (expect !== undefined && expect !== (tags.get(key) ?? null)) return false
      mkdirSync(dirname(at(key)), { recursive: true })
      copyFileSync(file, at(key))
      tags.set(key, `"${tags.size}-${Math.random()}"`)
      this.puts.push(key)
      return true
    },
  }
}

function machine(...cases) {
  const dir = tmp()
  mkdirSync(join(dir, 'objects'))
  writeFileSync(join(dir, FILE), 'data')
  writeFileSync(join(dir, 'catalogue.json'), JSON.stringify(cat(...cases)))
  return dir
}

test('two machines pushing at once both keep their case', () => {
  const r2 = bucket()
  const first = machine(entry({ id: 'c-0000000a' }))
  const second = machine(entry({ id: 'c-0000000b' }))
  r2.beforeCatalogue = () => syncPush(second, r2)

  assert.equal(syncPush(first, r2).cases, 2)
  assert.equal(syncPull(second, r2).cases.length, 2)
})

test('a file already in R2 is not uploaded again, and files go before the catalogue', () => {
  const r2 = bucket()
  const dir = machine(entry())
  assert.equal(syncPush(dir, r2).uploaded, 1)
  assert.equal(r2.puts[0], `eval-cases/${FILE}`)
  assert.equal(syncPush(dir, r2).uploaded, 0)
})

test('a push deletes the files of a removed case, here and in R2, and keeps shared ones', () => {
  const r2 = bucket()
  const other = `objects/${'c'.repeat(64)}.tar.gz`
  const dir = machine(entry(), entry({ id: 'c-00000002', snapshot: { ...entry().snapshot, file: other } }))
  writeFileSync(join(dir, other), 'other')
  syncPush(dir, r2)
  writeFileSync(join(dir, 'catalogue.json'), JSON.stringify(cat(entry())))

  assert.equal(syncPush(dir, r2).removed, 1)
  assert.equal(r2.exists(`eval-cases/${other}`), false)
  assert.equal(existsSync(join(dir, other)), false)
  assert.equal(r2.exists(`eval-cases/${FILE}`), true)
})

test('a pull drops the local files of a case another machine removed', () => {
  const r2 = bucket()
  const first = machine(entry())
  syncPush(first, r2)
  const second = machine(entry())
  syncPull(second, r2)
  writeFileSync(join(first, 'catalogue.json'), JSON.stringify(cat()))
  syncPush(first, r2)

  syncPull(second, r2)
  assert.equal(existsSync(join(second, FILE)), false)
})

test('a pushed version can be read back by its hash', () => {
  const r2 = bucket()
  const { hash } = syncPush(machine(entry()), r2)
  const file = join(tmp(), 'v.json')
  r2.get(`eval-cases/catalogue/${hash}.json`, file)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).cases, [entry()])
})

test('a transcript yields its start commit, skill calls and the version a skill was loaded from', () => {
  const at = (n) => `2026-01-01T00:00:0${n}.000Z`
  const user = (n, text, extra) => ({ type: 'user', timestamp: at(n), cwd: '/w', message: { content: [{ type: 'text', text }] }, ...extra })
  const tool = (n, id, name, input) => ({ type: 'assistant', timestamp: at(n), message: { model: 'm1', content: [{ type: 'tool_use', id, name, input }] } })
  const gitStatus = 'Current branch: feat/x\n\nStatus:\nM a.ts\n\nRecent commits:\nabc1234 feat: x\ndef5678 fix: y'
  const file = join(tmp(), 's1.jsonl')
  const records = [
    { type: 'attachment', timestamp: at(0), cwd: '/w', attachment: { type: 'session_context', context: { gitStatus } } },
    user(1, 'please commit'),
    tool(2, 't1', 'Bash', { command: 'git add -A && git commit -m "feat: z"' }),
    { type: 'user', timestamp: at(3), message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: '[feat/x 9999999] feat: z\n 1 file changed' }] } },
    tool(4, 't2', 'Skill', { skill: 'code-review:start-cr' }),
    user(5, 'Base directory for this skill: /h/plugins/cache/market/code-review/0.16.0/skills/start-cr', { isMeta: true }),
    tool(6, 't3', 'Bash', { command: 'ls /h/plugins/cache/market/code-review/0.9.0' }),
  ]
  writeFileSync(file, `${records.map((r) => JSON.stringify(r)).join('\n')}\n{"half`)

  const s = facts(file)
  assert.deepEqual([s.startCommit, s.dirtyAtStart, s.branch], ['abc1234', true, 'feat/x'])
  assert.deepEqual(s.skills, [{ name: 'code-review:start-cr', at: at(4) }])
  assert.deepEqual(s.plugins, [{ name: 'code-review', version: '0.16.0', skills: ['code-review:start-cr'] }])
  assert.deepEqual(s.commits, [{ at: at(3), branch: 'feat/x', sha: '9999999' }])
  assert.equal(s.headMoves.length, 1)
  assert.deepEqual(s.prompts, ['please commit'])
})
