// The eval case catalogue: what a valid entry is, and how two copies of the catalogue merge.
import { isDeepStrictEqual } from 'node:util'

const EVIDENCE = ['session-start', 'transcript', 'reflog', 'by-date', 'pr']
const CHANGE_TYPES = ['feature', 'fix', 'refactor', 'tests', 'docs', 'config', 'migration']
const LABELS = ['owner', 'model', 'history', 'none']

const SHA = /^[0-9a-f]{40}$/
const OBJECT = /^objects\/[0-9a-f]{64}\.tar\.gz$/
const text = (v) => typeof v === 'string' && v.trim() !== ''
const texts = (v) => Array.isArray(v) && v.every(text)
const oneOf = (list) => (v) => list.includes(v)
const orNull = (test) => (v) => v === null || test(v)

export function entryErrors(entry) {
  const errors = []
  const check = (path, value, test, want) => test(value) || errors.push(`${path}: expected ${want}, got ${JSON.stringify(value)}`)
  const each = (path, list, fn) => {
    if (Array.isArray(list)) list.forEach((item, i) => fn(`${path}[${i}]`, item ?? {}))
    else errors.push(`${path}: expected a list, got ${JSON.stringify(list)}`)
  }
  const { source = {}, snapshot = {}, traits = {}, sessions, plugins, fits, sets } = entry

  check('id', entry.id, (v) => /^c-[0-9a-f]{8}$/.test(v), 'c- and 8 hex characters')
  check('title', entry.title, text, 'text')
  check('source.kind', source.kind, oneOf(['session', 'pr']), 'session or pr')
  check('source.repo', source.repo, (v) => /^[^/\s]+\/[^/\s]+$/.test(v), 'owner/repo')
  check('snapshot.commit', snapshot.commit, (v) => SHA.test(v), 'a full commit sha')
  check('snapshot.evidence', snapshot.evidence, oneOf(EVIDENCE), EVIDENCE.join(' | '))
  check('snapshot.dirty', snapshot.dirty, (v) => v === null || typeof v === 'boolean', 'true, false or null when unknown')
  check('snapshot.file', snapshot.file, orNull((v) => OBJECT.test(v)), 'an object path or null')
  if (snapshot.change) {
    check('snapshot.change.head', snapshot.change.head, (v) => SHA.test(v), 'a full commit sha')
    check('snapshot.change.file', snapshot.change.file, orNull((v) => OBJECT.test(v)), 'an object path or null')
  }
  each('sessions', sessions, (p, s) => {
    check(`${p}.id`, s.id, text, 'a session id')
    check(`${p}.role`, s.role, oneOf(['main', 'earlier', 'later']), 'main, earlier or later')
    check(`${p}.file`, s.file, orNull((v) => OBJECT.test(v)), 'an object path or null')
  })
  each('plugins', plugins, (p, x) => {
    check(`${p}.name`, x.name, text, 'a plugin name')
    check(`${p}.version`, x.version, orNull(text), 'a version or null')
    check(`${p}.skills`, x.skills, texts, 'a list of skill names')
  })
  each('fits', fits, (p, f) => {
    check(`${p}.plugin`, f.plugin, text, 'a plugin name')
    check(`${p}.use`, f.use, text, 'what the case can test')
  })
  if (Array.isArray(fits) && !fits.length) errors.push('fits: expected at least one plugin this case can test')
  check('traits.languages', traits.languages, texts, 'a list')
  check('traits.area', traits.area, texts, 'a list')
  check('traits.tags', traits.tags, texts, 'a list')
  check('traits.changeType', traits.changeType, oneOf(CHANGE_TYPES), CHANGE_TYPES.join(' | '))
  each('sets', sets, (p, s) => {
    check(`${p}.set`, s.set, text, 'a set name')
    check(`${p}.role`, s.role, oneOf(['tuning', 'control']), 'tuning or control')
    check(`${p}.label`, s.label, oneOf(LABELS), LABELS.join(' | '))
  })
  if (snapshot.file === null && !sets?.length) errors.push('snapshot.file: null is only for a case whose data sits in an older set (sets[])')
  return errors
}

const mainSession = (c) => c.sessions.find((s) => s.role === 'main')?.id ?? null

export const findDuplicate = (cases, entry) =>
  cases.find(
    (c) =>
      c.source.repo === entry.source.repo &&
      c.snapshot.commit === entry.snapshot.commit &&
      (c.snapshot.change?.head ?? null) === (entry.snapshot.change?.head ?? null) &&
      mainSession(c) === mainSession(entry),
  )

// Three-way merge by case id. `base` is the catalogue as last synced, so a case missing on one side counts as deleted
// only when base had it.
export function merge(base, local, remote) {
  const [was, mine, theirs] = [base, local, remote].map((cat) => new Map(cat.cases.map((c) => [c.id, c])))
  const cases = []
  const conflicts = []
  for (const id of new Set([...theirs.keys(), ...mine.keys()])) {
    const [b, l, r] = [was.get(id), mine.get(id), theirs.get(id)]
    if (isDeepStrictEqual(b, l) || isDeepStrictEqual(l, r)) r && cases.push(r)
    else if (isDeepStrictEqual(b, r)) l && cases.push(l)
    else conflicts.push(id)
  }
  if (conflicts.length) throw new Error(`changed both here and in R2: ${conflicts.join(', ')}; make the local entry match one side, then retry`)
  return { schema: 1, cases }
}

// One pull request can sit in several cases, each at another commit. Tuning on any of them spoils the others as controls.
// With `plugin`, only that plugin's own sets count: a rule of one plugin is not shaped by what tuned another.
export function controls(cases, plugin) {
  const rows = (c) => c.sets.filter((s) => !plugin || s.set.split('/')[0] === plugin)
  const change = (c) => (c.source.pr ? `${c.source.repo}#${c.source.pr}` : c.id)
  const tuned = new Set(cases.filter((c) => rows(c).some((s) => s.role === 'tuning')).map(change))
  return cases.filter((c) => rows(c).length > 0 && !tuned.has(change(c)))
}
