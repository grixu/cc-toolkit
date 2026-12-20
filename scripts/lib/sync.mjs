// Keeps the local catalogue and the one in R2 in step. `objects` is the R2 client, so tests can pass a fake.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { merge } from './catalogue.mjs'

const KEY = 'eval-cases/catalogue.json'
const EMPTY = { schema: 1, cases: [] }

const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : EMPTY)
const filesOf = (c) => [c.snapshot.file, c.snapshot.change?.file, ...c.sessions.map((s) => s.file)].filter(Boolean)
const write = (file, cat) => writeFileSync(file, JSON.stringify(cat, null, 2) + '\n')

function fetchAndMerge(dir, objects) {
  mkdirSync(join(dir, 'catalogue'), { recursive: true, mode: 0o700 })
  const tmp = join(dir, 'remote.json')
  const etag = objects.get(KEY, tmp)
  const remote = etag === null ? EMPTY : read(tmp)
  rmSync(tmp, { force: true })
  return { etag, remote, merged: merge(read(join(dir, 'base.json')), read(join(dir, 'catalogue.json')), remote) }
}

export function syncPull(dir, objects) {
  const before = read(join(dir, 'catalogue.json')).cases.flatMap(filesOf)
  const { remote, merged } = fetchAndMerge(dir, objects)
  const kept = new Set(merged.cases.flatMap(filesOf))
  for (const name of before.filter((n) => !kept.has(n))) rmSync(join(dir, name), { force: true })
  write(join(dir, 'catalogue.json'), merged)
  write(join(dir, 'base.json'), remote)
  return merged
}

export function syncPush(dir, objects, attempts = 5) {
  let uploaded = 0
  for (let i = 0; i < attempts; i++) {
    const { etag, remote, merged } = fetchAndMerge(dir, objects)
    const known = new Set(remote.cases.flatMap(filesOf))

    // Files go first, so the catalogue never names one that is not there yet.
    for (const name of new Set(merged.cases.flatMap(filesOf))) {
      if (known.has(name) || objects.exists(`eval-cases/${name}`)) continue
      objects.put(`eval-cases/${name}`, join(dir, name))
      uploaded++
    }
    const tmp = join(dir, 'next.json')
    write(tmp, merged)
    const hash = createHash('sha256').update(readFileSync(tmp)).digest('hex')
    const version = join(dir, 'catalogue', `${hash}.json`)
    copyFileSync(tmp, version)
    objects.put(`eval-cases/catalogue/${hash}.json`, version)
    const won = objects.put(KEY, tmp, { expect: etag })
    rmSync(tmp)
    if (!won) continue
    // A file the catalogue in R2 named and the new one does not belongs to a removed case: delete it now, not later.
    const kept = new Set(merged.cases.flatMap(filesOf))
    const removed = [...known].filter((name) => !kept.has(name))
    for (const name of removed) {
      objects.delete(`eval-cases/${name}`)
      rmSync(join(dir, name), { force: true })
    }
    write(join(dir, 'catalogue.json'), merged)
    write(join(dir, 'base.json'), merged)
    return { hash, uploaded, removed: removed.length, cases: merged.cases.length }
  }
  throw new Error(`the catalogue in R2 kept changing; gave up after ${attempts} attempts`)
}
