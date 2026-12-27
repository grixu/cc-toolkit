import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { findingHash, fnv1a } from '../lib/text.mjs'
import { buildState, readHead } from '../state.mjs'
import { retrieval, savedPage, source, tempDir } from './helpers.mjs'

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'state.mjs')

// The decisions as the workflow hands them over: small JSON objects, a list continuing from one part into the next.
const inParts = ({ claims, conflicts, open_gaps, followups, method, ...start }) => [
  { ...start, claims: claims.slice(0, 2) },
  { claims: claims.slice(2), conflicts, open_gaps },
  { followups, method },
]
const writeParts = (outDir, files) => {
  mkdirSync(join(outDir, 'run', 'decisions-r1'), { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(outDir, 'run', 'decisions-r1', name), text)
}
const buildFromParts = (outDir, decisions) => {
  const fingerprints = inParts(decisions).map((part) => fnv1a(JSON.stringify(part))).join(',')
  const printed = spawnSync('node', [SCRIPT, 'build', outDir, join(outDir, 'run', 'decisions-r1'), '--parts', fingerprints, '--expect', fnv1a(JSON.stringify(decisions))], { encoding: 'utf8' }).stdout
  return { printed, result: JSON.parse(printed) }
}

const firstRun = (outDir) => {
  savedPage(outDir, 'pa', { url: 'https://docs.example.com/pricing' })
  savedPage(outDir, 'pb', { status: 403 })
  retrieval(outDir, 'r1-01', [
    source('pa', [
      { sub_question: 'q1', claim: 'Linux runners cost $0.006 per minute', quote: 'Linux costs $0.006 per minute.', date: '2026-11-01', value: { number: 0.006, unit: 'USD/min' } },
      { sub_question: 'q1', claim: 'Runners are free for public repositories', quote: 'Free for public repositories.' },
    ], { title: 'Runner pricing', published: '2026-11-01' }),
    source('pb', [{ sub_question: 'q2', claim: 'A forum says prices will rise', quote: 'Prices will rise.', recency_change: true }], { trust_tier: 'community' }),
  ])
  return {
    question: 'What do runners cost?',
    lang: 'en',
    size: 'small',
    today: '2026-12-21',
    extend: false,
    rounds: 1,
    sub_questions: [{ id: 'q1', question: 'Price?', closed_when: 'A price is stated.', closed: true }, { id: 'q2', question: 'Changes?', closed_when: 'A change is stated.', closed: false }],
    sources: [{ n: 1, page_id: 'pa', key: 'r1-01/0' }, { n: 2, page_id: 'pb', key: 'r1-01/1' }],
    claims: [
      { id: 'C1', key: 'r1-01/0/0', status: 'verified', sub_question: 'q1', critical: true, panel: 'agree' },
      { id: 'C2', key: 'r1-01/0/1', status: 'no-span', sub_question: 'q1', critical: false, panel: null },
      { id: 'C3', key: 'r1-01/1/0', status: 'refuted', sub_question: 'q2', critical: false, panel: 'band' },
    ],
    conflicts: [],
    open_gaps: ['Changes? \u2014 nothing verified'],
    followups: [{ question: 'Will prices rise?', why: 'Left open.' }],
    method: { size: 'small', rounds: 1 },
  }
}

test('state.json takes claim text from the retrieval files and URLs from the saved pages, by key', () => {
  const outDir = tempDir()
  const decisions = firstRun(outDir)

  const built = buildState(outDir, decisions)
  const state = readJson(join(outDir, 'state.json'))

  assert.deepEqual(built, { ok: true, run: 1, sources: 2, claims: 3, verified: 1, skipped: [], fingerprint: fnv1a(JSON.stringify(decisions)) })
  assert.deepEqual(state.sources[0], { n: 1, page_id: 'pa', url: 'https://docs.example.com/pricing', requested_url: 'https://docs.example.com/pricing', title: 'Runner pricing', tier: 'primary', accessed: '2026-12-21', published: '2026-11-01', status: 200 })
  assert.deepEqual(state.claims[0], { id: 'C1', key: 'r1-01/0/0', run: 1, sub_question: 'q1', source: 1, status: 'verified', critical: true, panel: 'agree', text: 'Linux runners cost $0.006 per minute', quote: 'Linux costs $0.006 per minute.', date: '2026-11-01', value: { number: 0.006, unit: 'USD/min' } })
  assert.equal(state.claims[2].recency_change, true)
  assert.deepEqual(state.followups, [{ question: 'Will prices rise?', why: 'Left open.' }])
})

test('the writer\'s input holds verified claims and their sources only', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))

  const given = readJson(join(outDir, 'synthesis-input.json'))

  assert.deepEqual(given.claims.map((claim) => claim.id), ['C1'])
  assert.deepEqual(given.sources.map((listed) => listed.n), [1])
  assert.deepEqual(given.open_gaps, ['Changes? \u2014 nothing verified'])
  assert.equal(given.extending, false)
})

test('a claim verified without its code check keeps that mark in the state and in the writer\'s input', () => {
  const outDir = tempDir()
  const decisions = firstRun(outDir)
  decisions.claims[0].code_checked = false

  buildState(outDir, decisions)

  assert.equal(readJson(join(outDir, 'state.json')).claims[0].code_checked, false)
  assert.equal(readJson(join(outDir, 'synthesis-input.json')).claims[0].code_checked, false)
})

const extension = (overrides = {}) => ({
  question: 'What do runners cost?', run_question: 'And on ARM?', lang: 'en', size: 'small', today: '2026-12-22', extend: true, rounds: 1,
  sub_questions: [{ id: 'q3', question: 'ARM?', closed_when: 'An ARM price is stated.', closed: true }],
  sources: [{ n: 3, page_id: 'pc', key: 'r2-01/1' }],
  claims: [{ id: 'C4', key: 'r2-01/0/0', status: 'verified', sub_question: 'q3' }, { id: 'C5', key: 'r2-01/1/0', status: 'verified', sub_question: 'q3' }],
  followups: [], open_gaps: [], conflicts: [], method: { size: 'small', rounds: 1 },
  ...overrides,
})
const ARM_PRICE = { sub_question: 'q3', claim: 'ARM runners cost $0.005 per minute', quote: 'ARM costs $0.005.' }
const secondRound = (outDir) => {
  savedPage(outDir, 'pc')
  retrieval(outDir, 'r2-01', [source('pa', [ARM_PRICE]), source('pc', [{ sub_question: 'q3', claim: 'ARM runners are generally available', quote: 'Generally available.' }])])
}

test('a claim with no finding on disk, or on a page that was never saved, is left out and reported while the rest is written', () => {
  const outDir = tempDir()
  const decisions = firstRun(outDir)
  retrieval(outDir, 'r1-02', [source('never-saved', [{ sub_question: 'q1', claim: 'Runners are fast', quote: 'They are fast.' }])])
  decisions.sources.push({ n: 3, page_id: 'never-saved', key: 'r1-02/0' })
  decisions.claims.push({ id: 'C4', key: 'r1-09/0/0', status: 'verified', sub_question: 'q1' }, { id: 'C5', key: 'r1-02/0/0', status: 'verified', sub_question: 'q1' })

  const built = buildState(outDir, decisions)
  const state = readJson(join(outDir, 'state.json'))

  assert.deepEqual(built.skipped.map((claim) => claim.id), ['C4', 'C5'])
  assert.deepEqual(state.claims.map((claim) => claim.id), ['C1', 'C2', 'C3'])
  assert.deepEqual(state.sources.map((listed) => listed.page_id), ['pa', 'pb'])
})

test('a source whose page id is a path is never read', () => {
  const outDir = tempDir()
  const decisions = firstRun(outDir)
  decisions.sources.push({ n: 3, page_id: '../retrieval/r1-01', key: 'r1-01/0' })

  buildState(outDir, decisions)

  assert.deepEqual(readJson(join(outDir, 'state.json')).sources.map((listed) => listed.n), [1, 2])
})

test('a claim whose finding on disk is not the one that was checked is left out', () => {
  const outDir = tempDir()
  const decisions = firstRun(outDir)
  const checked = { sub_question: 'q1', claim: 'Linux runners cost $0.006 per minute', quote: 'Linux costs $0.006 per minute.', date: '2026-11-01', value: { number: 0.006, unit: 'USD/min' } }
  decisions.claims[0].hash = findingHash({ ...checked, value: { number: 0.008, unit: 'USD/min' } }, 'pa')
  decisions.claims[1].hash = findingHash({ sub_question: 'q1', claim: 'Runners are free for public repositories', quote: 'Free for public repositories.' }, 'pa')

  const built = buildState(outDir, decisions)

  assert.deepEqual(built.skipped.map((claim) => claim.id), ['C1'])
  assert.deepEqual(readJson(join(outDir, 'state.json')).claims.map((claim) => claim.id), ['C2', 'C3'])
})

test('decisions that are not the ones the workflow fingerprinted write nothing', () => {
  const outDir = tempDir()
  const decisions = firstRun(outDir)

  assert.throws(() => buildState(outDir, decisions, { expected: '00000000' }), /nothing was written/)
  assert.equal(existsSync(join(outDir, 'state.json')), false)
  assert.equal(existsSync(join(outDir, 'synthesis-input.json')), false)
})

const miscopied = (json) => json.replace('nothing verified', 'nothing verifed')

test('a part copied with a changed word is named by its position, and nothing is written or quoted back', () => {
  const outDir = tempDir()
  const decisions = firstRun(outDir)
  const [first, second, third] = inParts(decisions).map((part) => JSON.stringify(part))
  writeParts(outDir, { 'part-01-a1.json': first, 'part-02-a1.json': miscopied(second), 'part-03-a1.json': third })

  const { printed, result } = buildFromParts(outDir, decisions)

  assert.equal(result.ok, false)
  assert.deepEqual(result.missing, [1])
  assert.equal(printed.includes('nothing verifed'), false)
  assert.equal(existsSync(join(outDir, 'state.json')), false)
})

test('a damaged part written again under another name completes the decisions, and the state is built from all of them', () => {
  const outDir = tempDir()
  const decisions = firstRun(outDir)
  const [first, second, third] = inParts(decisions).map((part) => JSON.stringify(part))
  writeParts(outDir, { 'part-01-a1.json': first, 'part-02-a1.json': miscopied(second), 'part-03-a1.json': third + '\n', 'part-02-a2.json': second })

  const { result } = buildFromParts(outDir, decisions)
  const written = readJson(join(outDir, 'state.json'))

  assert.equal(result.ok, true)
  assert.deepEqual(written.claims.map((claim) => claim.id + ' ' + claim.status), ['C1 verified', 'C2 no-span', 'C3 refuted'])
  assert.deepEqual(written.open_gaps, ['Changes? \u2014 nothing verified'])
  assert.deepEqual(written.followups, [{ question: 'Will prices rise?', why: 'Left open.' }])
})

test('a part copied with one closing brace too many, or one too few, is still the part the workflow sent', () => {
  const outDir = tempDir()
  const decisions = firstRun(outDir)
  const [first, second, third] = inParts(decisions).map((part) => JSON.stringify(part))
  writeParts(outDir, { 'part-01-a1.json': first, 'part-02-a1.json': second.slice(0, -1), 'part-03-a1.json': third + '}' })

  const { result } = buildFromParts(outDir, decisions)
  const written = readJson(join(outDir, 'state.json'))

  assert.equal(result.ok, true)
  assert.deepEqual(written.open_gaps, ['Changes? \u2014 nothing verified'])
  assert.deepEqual(written.method.size, 'small')
})

test('building the same extension twice returns the first result and adds nothing a second time', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))
  secondRound(outDir)

  const first = buildState(outDir, extension({ base: { runs: 1 } }))
  const again = buildState(outDir, extension({ base: { runs: 1 } }))
  const state = readJson(join(outDir, 'state.json'))

  assert.deepEqual(again, first)
  assert.equal(state.runs, 2)
  assert.deepEqual(state.claims.map((claim) => claim.id), ['C1', 'C2', 'C3', 'C4', 'C5'])
  assert.deepEqual(readdirSync(join(outDir, 'snapshots')), ['state-run1.json'])
})

test('an extension started from a run the state has moved past writes nothing', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))
  secondRound(outDir)
  buildState(outDir, extension({ base: { runs: 1 } }))

  assert.throws(() => buildState(outDir, extension({ base: { runs: 1 }, today: '2026-12-23', claims: [] })), /started from run 1/)
  assert.equal(readJson(join(outDir, 'state.json')).runs, 2)
})

test('a gap an earlier run left open stays open through an extension on another topic', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))
  secondRound(outDir)

  buildState(outDir, extension({ open_gaps: ['ARM on Windows? \u2014 nothing verified'] }))
  const kept = readJson(join(outDir, 'state.json')).open_gaps

  assert.deepEqual(kept, ['Changes? \u2014 nothing verified', 'ARM on Windows? \u2014 nothing verified'])
  assert.deepEqual(readJson(join(outDir, 'synthesis-input.json')).open_gaps, kept)
})

test('an extension that answers an earlier gap takes it off the open gaps and closes the sub-question it came from', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))
  secondRound(outDir)

  buildState(outDir, extension({ resolved_gaps: ['Changes? \u2014 nothing verified'], resolved_sub_questions: ['q2'] }))
  const state = readJson(join(outDir, 'state.json'))

  assert.deepEqual(state.open_gaps, [])
  assert.deepEqual(state.sub_questions.map((item) => [item.id, item.closed]), [['q1', true], ['q2', true], ['q3', true]])
  assert.deepEqual(readJson(join(outDir, 'synthesis-input.json')).open_gaps, [])
})

test('an extension that answers an earlier contradiction gap marks that conflict resolved', () => {
  const outDir = tempDir()
  const first = firstRun(outDir)
  first.conflicts = [{ topic: 'storage', claim_ids: ['C1', 'C3'], critical: false, status: 'open' }, { topic: 'billing unit', claim_ids: ['C1', 'C2'], critical: true, status: 'open' }]
  first.open_gaps = ['Sources contradict each other on: storage', 'Sources contradict each other on: billing unit']
  buildState(outDir, first)
  secondRound(outDir)

  buildState(outDir, extension({ resolved_gaps: ['Sources contradict each other on: storage'] }))
  const state = readJson(join(outDir, 'state.json'))

  assert.deepEqual(state.conflicts.map((conflict) => [conflict.topic, conflict.status]), [['storage', 'resolved'], ['billing unit', 'open']])
})

test('every run\'s method stays in the state, the newest last', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))
  secondRound(outDir)

  buildState(outDir, extension({ method: { size: 'small', rounds: 2 } }))
  const state = readJson(join(outDir, 'state.json'))

  assert.deepEqual(state.methods, [{ run: 1, question: 'What do runners cost?', size: 'small', rounds: 1 }, { run: 2, question: 'And on ARM?', size: 'small', rounds: 2 }])
  assert.deepEqual(state.method, { size: 'small', rounds: 2 })
})

test('an earlier state that kept only its last method keeps it as that run\'s when extended', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))
  const { methods, ...withoutMethods } = readJson(join(outDir, 'state.json'))
  writeFileSync(join(outDir, 'state.json'), JSON.stringify({ ...withoutMethods, method: { size: 'medium', rounds: 3 } }))
  secondRound(outDir)

  buildState(outDir, extension())

  assert.deepEqual(readJson(join(outDir, 'state.json')).methods.map((entry) => [entry.run, entry.question, entry.size]), [[1, 'What do runners cost?', 'medium'], [2, 'And on ARM?', 'small']])
})

test('extending appends: earlier sources and claims keep their ids, and the earlier files are snapshotted', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))
  secondRound(outDir)

  const built = buildState(outDir, extension())
  const state = readJson(join(outDir, 'state.json'))
  const given = readJson(join(outDir, 'synthesis-input.json'))

  assert.equal(built.run, 2)
  assert.deepEqual(state.sources.map((listed) => [listed.n, listed.page_id]), [[1, 'pa'], [2, 'pb'], [3, 'pc']])
  assert.deepEqual(state.claims.map((claim) => [claim.id, claim.source, claim.run]), [['C1', 1, 1], ['C2', 1, 1], ['C3', 2, 1], ['C4', 1, 2], ['C5', 3, 2]])
  assert.deepEqual(state.sub_questions.map((item) => item.id), ['q1', 'q2', 'q3'])
  assert.equal(state.rounds, 2)
  assert.equal(state.question, 'What do runners cost?')
  assert.deepEqual(state.history.map((entry) => entry.question), ['What do runners cost?', 'And on ARM?'])
  assert.deepEqual(given.claims.map((claim) => [claim.id, claim.new]), [['C1', false], ['C4', true], ['C5', true]])
  assert.equal(readJson(join(outDir, 'snapshots', 'state-run1.json')).runs, 1)
})

test('extending refuses a source or claim id that is already taken', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))
  savedPage(outDir, 'pc')
  retrieval(outDir, 'r2-01', [source('pc', [{ sub_question: 'q3', claim: 'ARM runners are generally available', quote: 'Generally available.' }])])
  const clashing = { extend: true, size: 'small', sub_questions: [], sources: [{ n: 2, page_id: 'pc', key: 'r2-01/0' }], claims: [] }

  assert.throws(() => buildState(outDir, clashing), /source id 2 is already pb/)
  assert.throws(() => buildState(outDir, { ...clashing, sources: [], claims: [{ id: 'C1', key: 'r2-01/0/0', status: 'verified' }] }), /claim id C1 already exists/)
  assert.deepEqual(readJson(join(outDir, 'state.json')).sources.map((listed) => listed.n), [1, 2])
})

test('the head gives an extending run its next ids, the page-to-source table and a fingerprint over every field it acts on', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))

  const head = readHead(join(outDir, 'state.json'))

  assert.deepEqual({ next_source: head.next_source, next_claim: head.next_claim, next_sub_question: head.next_sub_question, rounds: head.rounds }, { next_source: 3, next_claim: 4, next_sub_question: 3, rounds: 1 })
  assert.deepEqual(head.pages, [{ n: 1, page_id: 'pa' }, { n: 2, page_id: 'pb' }])
  assert.deepEqual(head.sub_questions, [{ id: 'q1', question: 'Price?', closed: true }, { id: 'q2', question: 'Changes?', closed: false }])
  assert.deepEqual(head.open_gaps, ['Changes? \u2014 nothing verified'])
  assert.equal(head.fingerprint, fnv1a('What do runners cost?\nsmall\n1\n1\n3\n4\n3\n1|pa\n2|pb\nq1|Price?|true\nq2|Changes?|false\nChanges? \u2014 nothing verified'))
})

test('the head keeps the report at its largest size after a smaller follow-up, so later follow-ups keep that cap', () => {
  const outDir = tempDir()
  buildState(outDir, { ...firstRun(outDir), size: 'large', method: { size: 'large', rounds: 1 } })
  secondRound(outDir)
  buildState(outDir, extension({ size: 'small', method: { size: 'small', rounds: 1 } }))

  const head = readHead(join(outDir, 'state.json'))

  assert.equal(head.size, 'large')
})

test('the head command with --to prints only the fingerprint and leaves the earlier text in the run folder', () => {
  const outDir = tempDir()
  buildState(outDir, firstRun(outDir))
  const headTo = (target) => JSON.parse(spawnSync('node', [SCRIPT, 'head', join(outDir, 'state.json'), '--to', target], { encoding: 'utf8' }).stdout)

  const printed = headTo(join(outDir, 'run', 'head.json'))
  const elsewhere = headTo(join(outDir, '..', 'head.json'))
  const stashed = JSON.parse(readFileSync(join(outDir, 'run', 'head.json'), 'utf8'))

  assert.deepEqual(Object.keys(printed), ['ok', 'fingerprint'])
  assert.equal(stashed.fingerprint, printed.fingerprint)
  assert.equal(stashed.question, 'What do runners cost?')
  assert.equal(elsewhere.ok, false)
})
