import assert from 'node:assert/strict'
import { test } from 'node:test'
import { render, validate } from '../index.mjs'
import { flowSpec, groupedSpec, hbarSpec, idsIn, lineSpec, referencesIn, rects, tableSpec } from './helpers.mjs'

const NO_COLOUR_ATTRIBUTES = /\s(fill|stroke|stop-color|style)="/

test('hbar draws every runner price as a bar from the zero line with its value written beside it', () => {
  const svg = render(hbarSpec())
  const bars = rects(svg, 'dr-chart__bar')
  const axisX = Number(/class="dr-chart__axis" x1="([\d.]+)"/.exec(svg)[1])

  assert.equal(bars.length, 4)
  assert.ok(bars.every((bar) => bar.x === axisX))
  assert.ok(Math.abs(bars[3].width / bars[0].width - 0.062 / 0.006) < 0.01)
  assert.ok(Math.abs(bars[2].width / bars[1].width - 2) < 0.01)
  for (const value of ['0.006', '0.005', '0.010', '0.062']) assert.match(svg, new RegExp('>' + value + '</text>'))
  assert.match(svg, />USD\/min<\/text>/)
})

test('hbar highlights only the accented datum and states every value in its description', () => {
  const svg = render(hbarSpec())

  assert.equal(svg.match(/dr-chart__bar--accent/g).length, 1)
  assert.match(/<rect class="dr-chart__bar dr-chart__bar--accent"/.exec(svg)[0], /accent/)
  assert.match(svg, /<desc id="fig-runner-price-desc">[^<]*Windows 2-core x64: 0\.010[^<]*macOS 3- or 4-core: 0\.062/)
  assert.match(svg, /role="img" aria-labelledby="fig-runner-price-title fig-runner-price-desc"/)
})

test('grouped-bar draws one bar per series in each group, with a legend', () => {
  const svg = render(groupedSpec())

  assert.equal(rects(svg, 'dr-chart__bar').length, 6 + 3)
  assert.equal(rects(svg, 'dr-chart__bar--s0').length, 2 + 1)
  assert.equal(svg.match(/dr-chart__bar--accent/g).length, 2 + 1)
  for (const name of ['Linux x64', 'Windows', 'macOS', '1 min', '10 min']) assert.match(svg, new RegExp('>' + name + '</text>'))
})

test('line draws one polyline per series and names each series at its line end', () => {
  const svg = render(lineSpec())

  assert.equal(svg.match(/<polyline/g).length, 2)
  assert.equal(svg.match(/<circle/g).length, 6)
  assert.match(svg, />Linux x64 0\.360<\/text>/)
  assert.match(svg, />macOS 3\.720<\/text>/)
  assert.equal(svg.match(/dr-chart__line--accent/g).length, 1 + 3)
})

test('line keeps its y axis at zero so a flat series does not look like growth', () => {
  const svg = render(lineSpec({ series: undefined, accent: undefined, data: [
    { label: 'Jan', value: 100, claim_id: 'C1', source_ids: ['S1'] },
    { label: 'Feb', value: 101, claim_id: 'C2', source_ids: ['S1'] },
  ] }))
  const [first, second] = [...svg.matchAll(/<circle class="[^"]*" cx="[\d.]+" cy="([\d.]+)"/g)].map((match) => Number(match[1]))

  assert.match(svg, />0<\/text>/)
  assert.ok(first - second < 3)
})

test('compare-table renders a real table with the highlighted column marked and the claim kept on each cell', () => {
  const html = render(tableSpec())

  assert.match(html, /^<div class="dr-table-wrap"/)
  assert.match(html, /<caption id="fig-runner-table-caption" class="dr-visually-hidden">Runner price per minute by size<\/caption>/)
  assert.match(html, /<th scope="row">2-core<\/th>/)
  assert.match(html, /<th scope="col" data-recommended="">Windows<\/th>/)
  assert.match(html, /<col class="dr-compare__rec"\/>/)
  assert.match(html, /<td data-recommended="" data-claim="C5"><span class="dr-num-cell">0\.01<\/span><\/td>/)
  assert.doesNotMatch(html, /<svg/)
})

test('compare-table highlights a whole row when the accent names a row', () => {
  const html = render(tableSpec({ accent: '3- or 4-core' }))

  assert.equal(html.match(/<tr data-recommended-row="">/g).length, 1)
  assert.match(html, /<tr data-recommended-row=""><th scope="row">3- or 4-core<\/th>/)
})

test('flow draws the nodes left to right with an arrow and a label between neighbours', () => {
  const svg = render(flowSpec())
  const nodes = rects(svg, 'dr-chart__node')

  assert.equal(nodes.length, 5)
  assert.ok(nodes.every((node, index) => index === 0 || node.x > nodes[index - 1].x + nodes[index - 1].width))
  assert.equal(svg.match(/marker-end="url\(#fig-pipeline-arrow\)"/g).length, 4)
  for (const label of ['queries', 'pages', 'claims', 'verified only']) assert.match(svg, new RegExp('>' + label + '</text>'))
  assert.equal(svg.match(/dr-chart__node--accent/g).length, 1)
})

test('flow wraps a long node label onto lines instead of truncating it', () => {
  const svg = render(flowSpec({ nodes: [
    { id: 'a', label: 'Collect primary sources' },
    { id: 'b', label: 'Verify' },
    { id: 'c', label: 'Write' },
    { id: 'd', label: 'Review' },
    { id: 'e', label: 'Publish' },
  ], edges: [{ from: 'a', to: 'b' }], accent: undefined }))

  for (const word of ['Collect', 'primary', 'sources']) assert.match(svg, new RegExp('>' + word + '</text>'))
  assert.doesNotMatch(svg, /…|\.\.\./)
})

test('the same spec renders to the same bytes', () => {
  for (const spec of [hbarSpec(), groupedSpec(), lineSpec(), flowSpec(), tableSpec()]) {
    assert.equal(render(spec), render(structuredCloneJson(spec)))
  }
})

test('figures carry classes only: no colour attribute, no style element, no script', () => {
  for (const spec of [hbarSpec(), groupedSpec(), lineSpec(), flowSpec()]) {
    const svg = render(spec)

    assert.doesNotMatch(svg, NO_COLOUR_ATTRIBUTES)
    assert.doesNotMatch(svg, /<style|<script|<foreignObject|\son\w+=|href=|@import/)
  }
})

test('text in a label is escaped, never interpreted as markup', () => {
  const svg = render(hbarSpec({ accent: undefined, data: [
    { label: '<img onerror=x> & "co"', value: 1, claim_id: 'C1', source_ids: ['S1'] },
  ] }))

  assert.doesNotMatch(svg, /<img/)
  assert.match(svg, /&lt;img onerror=x&gt; &amp; &quot;co&quot;/)
})

test('a long label widens the label column and every bar still starts at the axis', () => {
  const short = render(hbarSpec())
  const long = render(hbarSpec({ accent: undefined, data: [
    { label: 'Linux 2-core x64 (GitHub-hosted)', value: 0.006, claim_id: 'C3', source_ids: ['S1'] },
    { label: 'macOS', value: 0.062, claim_id: 'C6', source_ids: ['S1'] },
  ] }))
  const xOf = (svg) => rects(svg, 'dr-chart__bar')[0].x

  assert.ok(xOf(long) > xOf(short))
  assert.ok(rects(long, 'dr-chart__bar').every((bar) => bar.x + bar.width <= 640))
  assert.match(long, />Linux 2-core x64 \(GitHub-hosted\)<\/text>/)
})

test('a bar label wider than the label column is drawn shortened, with its whole text kept as the tooltip and in the description', () => {
  const long = 'AKS Standard/Premium with availability zones'
  const spec = hbarSpec({ accent: long, data: [
    { label: long, value: 0.006, claim_id: 'C3', source_ids: ['S1'] },
    { label: 'Linux', value: 0.008, claim_id: 'C4', source_ids: ['S1'] },
  ] })

  const { ok, errors, warnings } = validate(spec)
  const svg = render(spec)

  assert.deepEqual([ok, errors], [true, []])
  assert.deepEqual(warnings.map((warning) => [warning.code, warning.path]), [['text/shortened', 'data[0].label']])
  assert.match(svg, /<text class="dr-chart__label dr-chart__label--accent"[^>]*><title>AKS Standard\/Premium with availability zones<\/title>AKS Standard\/Premium[^<]*\u2026<\/text>/)
  assert.match(svg, /<desc[^>]*>[^<]*AKS Standard\/Premium with availability zones: 0\.006/)
  assert.equal(svg.match(/dr-chart__bar--accent/g).length, 1)
  assert.ok(rects(svg, 'dr-chart__bar').every((bar) => bar.x <= 8 + 240 + 10 && bar.x + bar.width <= 640))
})

test('a line chart label that cannot fit is still refused with a hint, since only bar labels are shortened', () => {
  const data = lineSpec().data.map((datum) => ({ ...datum, label: datum.label + ' of a very long and wordy fiscal reporting period' }))
  const { ok, errors } = validate(lineSpec({ data }))

  assert.equal(ok, false)
  assert.equal(errors[0].code, 'text/overflow')
  assert.match(errors[0].hint, /shorten the label to about \d+ characters/)
})

test('two figures inlined into one page share no id and every reference resolves', () => {
  const page = [
    render(hbarSpec()),
    render(flowSpec()),
    render(flowSpec(), { idPrefix: 'fig-second' }),
    render(hbarSpec(), { idPrefix: 'fig-third' }),
    render(tableSpec()),
  ].join('')
  const ids = idsIn(page)

  assert.equal(new Set(ids).size, ids.length)
  for (const reference of referencesIn(page)) assert.ok(ids.includes(reference), reference)
})

test('an id prefix that is not a slug is refused', () => {
  assert.throws(() => render(hbarSpec(), { idPrefix: 'Fig 1' }), { code: 'spec/id-prefix' })
})

test('grouped-bar and line refuse a series with a missing value', () => {
  const data = groupedSpec().data.slice(0, 5)

  assert.equal(validate(groupedSpec({ data })).errors[0].code, 'series/gap')
  assert.equal(validate(lineSpec({ data: lineSpec().data.slice(0, 5) })).errors[0].code, 'series/gap')
})

function structuredCloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}
