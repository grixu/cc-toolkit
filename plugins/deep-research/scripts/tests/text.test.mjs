import assert from 'node:assert/strict'
import { test } from 'node:test'
import { containsSpan, fnv1a, htmlToText, pageId } from '../lib/text.mjs'

const PAGE = 'Linux 2-core runners cost $0.006 per minute. Windows runners cost \u201c$0.010\u201d per minute \u2013 billed per minute, rounded up.'

test('a quote is found whatever its whitespace, case, quote marks and Markdown emphasis', () => {
  assert.equal(containsSpan(PAGE, 'linux 2-core   runners\ncost **$0.006** per minute'), true)
  assert.equal(containsSpan(PAGE, 'Windows runners cost "$0.010" per minute - billed per minute'), true)
})

test('a quote with an ellipsis is found when its parts appear in order', () => {
  assert.equal(containsSpan(PAGE, 'Linux 2-core runners ... billed per minute, rounded up'), true)
  assert.equal(containsSpan(PAGE, 'billed per minute, rounded up [...] Linux 2-core runners'), false)
})

test('parts of a quote that stand far apart on the page are not one quote', () => {
  const page = 'Linux 2-core runners are billed. ' + 'Unrelated paragraph about something else entirely. '.repeat(12) + 'Storage is free of charge for public repositories.'

  assert.equal(containsSpan(page, 'Linux 2-core runners ... free of charge for public repositories'), false)
})

test('a changed number, an invented sentence and a quote too short to identify are not found', () => {
  assert.equal(containsSpan(PAGE, 'Linux 2-core runners cost $0.008 per minute'), false)
  assert.equal(containsSpan(PAGE, 'macOS runners cost $0.062 per minute'), false)
  assert.equal(containsSpan(PAGE, 'per minute'), false)
  assert.equal(containsSpan('', 'Linux 2-core runners cost $0.006 per minute'), false)
})

test('a quote copied from a scraper\'s Markdown link is found in the page text', () => {
  assert.equal(containsSpan('See the pricing page for details on runner costs.', 'See the [pricing page](https://example.com/pricing) for details on runner costs'), true)
})

test('page text drops scripts and tags, keeps inline words whole and decodes entities', () => {
  const html = '<html><head><style>p{color:red}</style><script>var x = "<p>no</p>"</script></head><body><h1>Run&shy;ner pricing</h1><p>Costs <b>$0.006</b>&nbsp;per&#32;minute &amp; more.</p></body></html>'

  assert.equal(htmlToText(html), 'Run&shy;ner pricing\nCosts $0.006 per minute & more.')
})

test('the fingerprint is FNV-1a over UTF-16 code units, 8 hex digits', () => {
  assert.equal(fnv1a(''), '811c9dc5')
  assert.equal(fnv1a('a'), 'e40c292c')
  assert.equal(fnv1a('foobar'), 'bf9cf968')
})

test('a page id ignores the fragment, a trailing slash and the case of the host', () => {
  assert.equal(pageId('https://Docs.GitHub.com/en/billing/#pricing'), pageId('https://docs.github.com/en/billing'))
  assert.notEqual(pageId('https://docs.github.com/en/billing'), pageId('https://docs.github.com/en/Billing'))
})
