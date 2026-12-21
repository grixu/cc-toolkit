import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkRound } from '../check-findings.mjs'
import { fnv1a } from '../lib/text.mjs'
import { retrieval, savedPage, source, tempDir } from './helpers.mjs'

const PRICE = { sub_question: 'q1', claim: 'Linux runners cost $0.006 per minute', quote: 'Linux costs $0.006 per minute.' }

test('a span is "page" when the fetched page holds it, "excerpt" when only the retriever\'s excerpt does, else "missing"', () => {
  const outDir = tempDir()
  savedPage(outDir, 'pa', { text: 'Pricing\nLinux costs $0.006 per minute.' })
  savedPage(outDir, 'pb', { status: 403, text: 'Just a moment...', excerpt: 'Windows costs $0.010 per minute.' })
  retrieval(outDir, 'r1-01', [
    source('pa', [PRICE, { claim: 'macOS costs more', quote: 'macOS costs $0.062 per minute.' }, { claim: 'No quote given', quote: ' ' }]),
    source('pb', [{ claim: 'Windows runners cost $0.010 per minute', quote: 'Windows costs $0.010 per minute.' }]),
  ])

  const { findings, sources } = checkRound(outDir, 1)

  assert.deepEqual(findings.map((finding) => [finding.key, finding.span]), [['r1-01/0/0', 'page'], ['r1-01/0/1', 'missing'], ['r1-01/0/2', 'no-quote'], ['r1-01/1/0', 'excerpt']])
  assert.deepEqual(sources, [{ key: 'r1-01/0', page_id: 'pa', link: 'ok' }, { key: 'r1-01/1', page_id: 'pb', link: 'blocked' }])
})

test('a 404 or 410 source is dead, and a source whose page was never saved is unsaved', () => {
  const outDir = tempDir()
  savedPage(outDir, 'pa', { status: 404 })
  savedPage(outDir, 'pb', { status: 410 })
  savedPage(outDir, 'pc', { status: 0 })
  retrieval(outDir, 'r1-01', [source('pa', []), source('pb', []), source('pc', []), source('never-saved', [PRICE]), source('../../etc/passwd', [])])

  const { sources, findings } = checkRound(outDir, 1)

  assert.deepEqual(sources.map((listed) => listed.link), ['dead', 'dead', 'blocked', 'unsaved', 'unsaved'])
  assert.equal(sources[4].page_id, null)
  assert.equal(findings[0].span, 'missing')
})

test('the same claim from the same page is a duplicate of its first appearance, across retrievers and rounds', () => {
  const outDir = tempDir()
  savedPage(outDir, 'pa', { text: 'Linux costs $0.006 per minute.' })
  savedPage(outDir, 'pb', { text: 'Linux costs $0.006 per minute.' })
  retrieval(outDir, 'r1-01', [source('pa', [PRICE])])
  retrieval(outDir, 'r1-02', [source('pa', [{ ...PRICE, claim: 'linux runners  cost $0.006 per minute' }]), source('pb', [PRICE])])
  retrieval(outDir, 'r2-01', [source('pa', [PRICE])])

  const first = checkRound(outDir, 1)
  const second = checkRound(outDir, 2)

  assert.deepEqual(first.findings.map((finding) => finding.duplicate_of ?? null), [null, 'r1-01/0/0', null])
  assert.deepEqual(second.findings.map((finding) => [finding.key, finding.duplicate_of]), [['r2-01/0/0', 'r1-01/0/0']])
})

test('each finding carries a hash of its page, sub-question, claim, quote, date and value, whitespace collapsed', () => {
  const outDir = tempDir()
  savedPage(outDir, 'pa', { text: 'Linux costs $0.006 per minute.' })
  retrieval(outDir, 'r1-01', [source('pa', [{ sub_question: 'q1', claim: ' Linux runners cost\n$0.006 per minute ', quote: 'Linux costs  $0.006 per minute.', date: '2026-11-01', value: { number: 0.006, unit: 'USD/min' } }])])

  const { findings } = checkRound(outDir, 1)

  assert.equal(findings[0].hash, fnv1a('pa\nq1\nLinux runners cost $0.006 per minute\nLinux costs $0.006 per minute.\n2026-11-01\n0.006 USD/min'))
})

const LONG_PAGE = 'Pricing overview. '.repeat(20) + 'Linux costs $0.006 per minute.'

test('the retriever\'s excerpt is no evidence for a page that code fetched and could read', () => {
  const outDir = tempDir()
  savedPage(outDir, 'pa', { text: LONG_PAGE, excerpt: 'Linux is free for everyone, forever, on every plan.' })
  savedPage(outDir, 'shell', { text: 'Loading...', excerpt: 'Windows costs $0.010 per minute.' })
  retrieval(outDir, 'r1-01', [
    source('pa', [{ claim: 'Linux is free', quote: 'Linux is free for everyone, forever, on every plan.' }]),
    source('shell', [{ claim: 'Windows runners cost $0.010 per minute', quote: 'Windows costs $0.010 per minute.' }]),
  ])

  const { findings } = checkRound(outDir, 1)

  assert.deepEqual(findings.map((finding) => finding.span), ['missing', 'excerpt'])
})

test('a finding whose quote was not on the page does not make a later, well-quoted one a duplicate', () => {
  const outDir = tempDir()
  savedPage(outDir, 'pa', { text: LONG_PAGE })
  retrieval(outDir, 'r1-01', [source('pa', [{ ...PRICE, quote: 'Linux is billed at $0.006 for each minute.' }])])
  retrieval(outDir, 'r2-01', [source('pa', [PRICE])])

  const second = checkRound(outDir, 2)

  assert.deepEqual(second.findings.map((finding) => [finding.span, finding.duplicate_of ?? null]), [['page', null]])
})

test('a retrieval file that is not JSON yields no findings instead of failing the round', () => {
  const outDir = tempDir()
  savedPage(outDir, 'pa', { text: 'Linux costs $0.006 per minute.' })
  retrieval(outDir, 'r1-01', [source('pa', [PRICE])])
  retrieval(outDir, 'r1-02', 'not a list')

  assert.equal(checkRound(outDir, 1).findings.length, 1)
})
