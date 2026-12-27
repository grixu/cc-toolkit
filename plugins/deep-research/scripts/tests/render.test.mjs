import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gradeReport } from '../../evals/grade.mjs'
import { syncFromState } from '../check-report.mjs'
import { drawFigures, renderReport, renderTemplate } from '../render.mjs'
import { tempDir } from './helpers.mjs'
import { report, state } from './report-fixtures.mjs'

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'report')
const template = readFileSync(join(ASSETS, 'template.html'), 'utf8')
const render = (candidate, against = state(), options = {}) => renderReport(syncFromState(candidate, against), { template, css: 'body{}', ...options })

test('the template subset: escaped and raw values, sections over lists and truthy values, inverted sections, dotted names', () => {
  const view = { title: 'A & B', html: '<b>x</b>', items: [{ name: 'one' }, { name: 'two', flag: true }], empty: [], nested: { label: 'deep' }, note: 'shown' }

  assert.equal(renderTemplate('{{title}}|{{{html}}}|{{nested.label}}', view), 'A &amp; B|<b>x</b>|deep')
  assert.throws(() => renderTemplate('{{missing}}', view), /\{\{missing\}\}/)
  assert.equal(renderTemplate('{{#items}}[{{name}}{{#flag}}!{{/flag}}{{title}}]{{/items}}', view), '[oneA &amp; B][two!A &amp; B]')
  assert.equal(renderTemplate('{{#empty}}x{{/empty}}{{^empty}}none{{/empty}}{{#note}}({{.}}){{/note}}{{^note}}y{{/note}}', view), 'none(shown)')
  assert.throws(() => renderTemplate('{{#items}}x', view), /leaves \{\{#items\}\} open/)
})

test('a report renders into the template with citation chips, sources, method and no placeholder left', () => {
  const html = render(report())

  assert.match(html, /<html lang="en">/)
  assert.match(html, /<h1 class="dr-title">GitHub-hosted runner prices<\/h1>/)
  assert.match(html, /costs \$0\.006 per minute <a class="dr-cite" href="#src-1" data-tier="primary"><span class="dr-cite__n">1<\/span>/)
  assert.match(html, /<data value="0\.006" data-claim="C1">\$0\.006\/min<\/data>/)
  assert.match(html, /<li class="dr-source" id="src-2">/)
  assert.match(html, /<span class="dr-source__host">docs\.github\.com<\/span>/)
  assert.match(html, /<time datetime="2026-12-21">December 21, 2026<\/time>/)
  assert.match(html, /<dd class="dr-stat__value">75%<\/dd>/)
  assert.match(html, /<td role="cell">synth<\/td><td role="cell"><span class="dr-model">opus · high<\/span><\/td>/)
  assert.match(html, /<li><a href="#follow-ups">Follow-ups<\/a><\/li>/)
  assert.doesNotMatch(html, /id="compare"/)
  assert.doesNotMatch(html, /\{\{|\}\}/)
  assert.equal(gradeReport(html, { kind: 'html' }).truncation.reasons.includes('unclosed-tag'), false)
})

test('a report with no contradictions, open questions or follow-ups still has every section the grader requires, each saying so', () => {
  const html = render(report(), state({ followups: [] }))

  assert.deepEqual(gradeReport(html, { kind: 'html' }).sections.missing, [])
  assert.match(html, /<h2 id="contradictions-h">Contradictions<\/h2>\s*<p class="dr-section__intro">None found\.<\/p>/)
  assert.match(html, /<h2 id="open-questions-h">Open questions<\/h2>\s*<p class="dr-section__intro">None found\.<\/p>/)
  assert.match(html, /<section id="follow-ups"[^]*?None found\./)
})

test('markup a writer copied from a page cannot run script in the report', () => {
  const hostile = report({
    answer: { ...report().answer, points: ['Windows costs $0.010 <a href="javascript:alert(1)" onclick="steal()">per minute</a> [1].<script>alert(2)</script><img src=x onerror=alert(3)>'] },
    findings: [{ ...report().findings[0], body: '<p style="position:fixed" onmouseover="x()">Linux [1].</p><a href="JaVa&#x09;ScRiPt:alert(4)">price</a><a href="https://docs.github.com/pricing">docs</a>' }, report().findings[1]],
  })
  const redirected = state({ sources: state().sources.map((listed) => (listed.n === 1 ? { ...listed, url: 'javascript:alert(5)' } : listed)) })

  const html = render(hostile, redirected)

  assert.doesNotMatch(html, /javascript:|onclick|onerror|onmouseover|<script|<img|style="position/i)
  assert.match(html, /<a href="https:\/\/docs\.github\.com\/pricing">docs<\/a>/)
  assert.match(html, /<a class="dr-source__title" href="#src-1">/)
})

test('a Polish report takes Polish labels, and a run without a panel shows the empty panel stat', () => {
  const polish = state({ lang: 'pl', method: { ...state().method, panel: { mode: 'none', label: 'bez panelu' } } })

  const html = render(report(), polish)

  assert.match(html, /<h2 id="sources-h">Źródła<\/h2>/)
  assert.match(html, /<div class="dr-stat" data-empty>\s*<dt>Zgodność panelu<\/dt>\s*<dd class="dr-stat__value">Bez panelu decyzyjnego<\/dd>/)
  assert.match(html, /21 grudnia 2026/)
})

test('a comparison marks the recommended option on its column, header and cells', () => {
  const compare = { caption: 'Prices', criteriaLabel: 'Criterion', options: [{ name: 'Linux', recommended: true }, { name: 'Windows' }], rows: [{ label: 'Price', cells: ['$0.006 per minute [1]', '$0.010 per minute [1]'] }], notes: ['Per minute [1].'] }

  const html = render(report({ compare }))

  assert.match(html, /<colgroup><col><col class="dr-compare__rec"><col><\/colgroup>/)
  assert.match(html, /<th scope="col" data-recommended><span class="dr-rec-flag">Recommended<\/span>Linux<\/th><th scope="col">Windows<\/th>/)
  assert.match(html, /<td data-recommended>\$0\.006 per minute <a class="dr-cite"/)
  assert.match(html, /style="--dr-columns: 3"/)
})

const CHART = { id: 'runner-price', kind: 'hbar', title: 'Price per minute', unit: 'USD/min', source_ids: ['S1'], data: [{ label: 'Linux', value: 0.006, claim_id: 'C1', source_ids: ['S1'] }] }
const TABLE = { id: 'price-table', kind: 'compare-table', title: 'Prices', source_ids: ['S1'], columns: ['Linux', 'Windows'], accent: 'Linux', rows: [{ label: 'Price', cells: [{ value: 0.006, unit: 'USD', claim_id: 'C1', source_ids: ['S1'] }, { value: 0.01, unit: 'USD', claim_id: 'C2', source_ids: ['S1'] }] }] }
const FLOW = { id: 'billing-flow', kind: 'flow', title: 'How a job is billed', source_ids: ['S1'], nodes: [{ id: 'run', label: 'Job runs' }, { id: 'bill', label: 'Minutes billed' }], edges: [{ from: 'run', to: 'bill' }] }
const withFigures = (...specs) => report({ figureSpecs: specs, findings: [{ ...report().findings[0], body: '<p>Prices [1].</p>' + specs.map((spec) => '<p>{{figure:' + spec.id + '}}</p>').join('') }, report().findings[1]] })

test('a figure marker becomes a figure drawn by the built-in generator, under an id of its own', () => {
  const html = render(withFigures(CHART, TABLE))

  assert.match(html, /<figure class="dr-figure" id="fig-runner-price" data-kind="chart"><div class="dr-figure__body"><svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" id="drawing-runner-price" class="dr-chart dr-chart--hbar"/)
  assert.match(html, /id="fig-price-table" data-kind="chart"><div class="dr-figure__body"><div class="dr-table-wrap"[^>]*><table id="drawing-price-table"/)
  assert.match(html, /<figcaption><span class="dr-figure__title">Price per minute<\/span> <a class="dr-cite" href="#src-1"/)
  assert.equal(html.match(/id="fig-runner-price"/g).length, 1)
  assert.doesNotMatch(html, /data-state="pending"/)
})

test('a figure the generator refuses, or a renderer that throws or returns nothing, leaves a pending slot and the rest of the report', () => {
  const refused = render(withFigures({ ...CHART, unit: '' }))
  const thrown = render(withFigures(CHART), state(), { renderFigure: () => { throw new Error('bad spec') } })
  const empty = render(withFigures(CHART), state(), { renderFigure: () => undefined })

  for (const html of [refused, thrown, empty]) {
    assert.match(html, /id="fig-runner-price" data-kind="chart" data-state="pending"><div class="dr-figure__body"><p>Figure not rendered<\/p>/)
    assert.match(html, /<h2 id="sources-h">Sources<\/h2>/)
  }
})

test('a flow a diagram skill drew is embedded sanitized, and the built-in generator draws it when the file is missing or unsafe', async () => {
  const figuresDir = tempDir()
  writeFileSync(join(figuresDir, 'billing-flow.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><rect id="box" width="10" height="10" onclick="alert(2)"/></svg>')

  const fromSkill = await drawFigures([FLOW, CHART], { figuresDir, skill: 'fireworks-tech-graph' })
  const noFile = await drawFigures([FLOW], { figuresDir: tempDir(), skill: 'fireworks-tech-graph' })
  const noSkill = await drawFigures([FLOW], {})

  assert.doesNotMatch(fromSkill.drawings.get('billing-flow'), /<script|onclick/)
  assert.match(fromSkill.drawings.get('runner-price'), /class="dr-chart dr-chart--hbar"/)
  assert.match(noFile.drawings.get('billing-flow'), /class="dr-chart dr-chart--flow"/)
  assert.deepEqual(noFile.notes.map((note) => [note.kind, note.id]), [['fallback', 'billing-flow']])
  assert.doesNotMatch(noFile.notes[0].detail, /\//)
  assert.match(noSkill.drawings.get('billing-flow'), /class="dr-chart dr-chart--flow"/)
  assert.deepEqual(noSkill.notes, [])
})

test('figures that were not drawn as asked, and what the token total covers, are said in the method block', () => {
  const measured = state({ method: { ...state().method, tokens: { output: 41000, scope: 'output tokens of the run up to the writing of the report' } } })

  const html = render(withFigures(FLOW), measured, { figureNotes: [{ kind: 'fallback', id: 'billing-flow', detail: 'fireworks-tech-graph: no file' }] })

  assert.match(html, /<li>Diagram drawn by the built-in generator \(billing-flow\): fireworks-tech-graph: no file<\/li>/)
  assert.match(html, /<li>Token total: output tokens of the run up to the writing of the report\. Cost is not measured\.<\/li>/)
})

test('a report with every optional section fills every name the template asks for', () => {
  const full = report({
    compare: { intro: 'Per minute [1].', caption: 'Prices', criteriaLabel: 'Criterion', options: [{ name: 'Linux', recommended: true }, { name: 'Windows' }], rows: [{ label: 'Price', cells: ['$0.006 [1]', '$0.010 [1]'] }], notes: ['List prices [1].'] },
    contradictions: [{ topic: 'Effective date', status: 'resolved', claims: [{ text: 'January 2026 [2]', attribution: 'Changelog [2]' }, { text: 'March 2026', attribution: 'Docs [1]' }], resolution: 'The changelog is newer [2].' }, { topic: 'Minimum billing', status: 'open', claims: [{ text: 'One minute [1]', attribution: 'Docs [1]' }], resolution: '' }],
    openQuestions: [{ question: 'What do larger runners cost?', why: 'No verified price.' }],
  })
  const noted = state({ method: { ...state().method, notes: ['Setup was not run.'] } })

  const html = render(full, noted)

  assert.match(html, /id="compare"/)
  assert.match(html, /id="contradictions"/)
  assert.match(html, /id="open-questions"/)
  assert.match(html, /<li>Setup was not run\.<\/li>/)
})

test('rendering fails on a citation without a source and on a source nothing cites', () => {
  const synced = syncFromState(report(), state())

  assert.throws(() => renderReport({ ...synced, sources: synced.sources.slice(0, 1) }, { template, css: '' }), /\[2\] has no source/)
  assert.throws(() => renderReport({ ...synced, sources: [...synced.sources, state().sources[2]] }, { template, css: '' }), /nothing cites source\(s\) 3/)
})

test('rendering fails when a table cell states a key figure\'s claim with another value', () => {
  const compare = (value) => ({ caption: 'Prices', criteriaLabel: 'Runner', options: [{ name: 'Price' }], rows: [{ label: 'Linux', cells: ['<data value="' + value + '" data-claim="C1">$' + value + '</data> [1]'] }], notes: [] })

  assert.match(render(report({ compare: compare('0.006') })), /<td><data value="0\.006" data-claim="C1">/)
  assert.throws(() => render(report({ compare: compare('0.008') })), /claim C1 is stated with different values: 0\.006, 0\.008/)
})

test('braces in any text of the report render as written, and the writer\'s figure marker still becomes its figure', () => {
  const spec = { id: 'runner-price', kind: 'hbar', title: 'Price per {{unit}}', unit: 'USD/min', accent: 'Linux', source_ids: ['S1'], data: [{ label: 'Linux', value: 0.006, claim_id: 'C1', source_ids: ['S1'] }, { label: 'Windows', value: 0.01, claim_id: 'C2', source_ids: ['S1'] }] }
  const braced = report({ title: 'Templates {{like this}}', figureSpecs: [spec], findings: [{ ...report().findings[0], body: '<p>The docs write {{runner.price}} and {"a": {"b": 1}} [1].</p><p>{{figure:runner-price}}</p>' }, report().findings[1]] })
  const bracedState = state({
    sources: state().sources.map((listed) => (listed.n === 1 ? { ...listed, title: 'Pricing }} v2' } : listed)),
    followups: [{ question: 'What does {{matrix.os}} cost?', why: 'Left open.' }],
    method: { ...state().method, notes: ['A note with {{braces}}.'] },
  })

  const html = render(braced, bracedState)

  assert.match(html, /<h1 class="dr-title">Templates \{\{like this\}\}<\/h1>/)
  assert.match(html, /The docs write \{\{runner\.price\}\} and \{"a": \{"b": 1\}\}/)
  assert.match(html, /Pricing \}\} v2/)
  assert.match(html, /What does \{\{matrix\.os\}\} cost\?/)
  assert.match(html, /<li>A note with \{\{braces\}\}\.<\/li>/)
  assert.match(html, /<figure class="dr-figure" id="fig-runner-price" data-kind="chart"><div class="dr-figure__body"><svg/)
  assert.match(html, /<span class="dr-figure__title">Price per \{\{unit\}\}<\/span>/)
})

test('a template with braces outside any tag the renderer reads fails instead of shipping them', () => {
  assert.throws(() => renderTemplate('<h1>{{title}</h1>', { title: 'Runners' }), /braces outside a tag/)
})

test('the models table says no step has a token count of its own, and shows the run\'s total', () => {
  const html = render(report())

  assert.match(html, /<td role="cell">synth<\/td><td role="cell"><span class="dr-model">opus · high<\/span><\/td><td role="cell" class="dr-num-col">not recorded<\/td>/)
  assert.match(html, /<td role="cell">Total<\/td><td role="cell"><\/td><td role="cell" class="dr-num-col">41000<\/td>/)
})

test('an extended report lists the method of every run, the newest last', () => {
  const methods = [
    { run: 1, question: 'What do runners cost?', size: 'small', rounds: 2, claims: { total: 7, verified: 5 }, tokens: { output: 30000 } },
    { run: 2, question: 'And on ARM?', size: 'small', rounds: 1, claims: { total: 3, verified: 3 }, tokens: { output: null } },
  ]

  const html = render(report(), state({ methods }))

  assert.match(html, /<caption id="runs-cap" class="dr-label">Runs of this report<\/caption>/)
  assert.match(html, /<td role="cell" class="dr-num-col">1<\/td><td role="cell">What do runners cost\?<\/td><td role="cell">small<\/td><td role="cell" class="dr-num-col">2<\/td><td role="cell" class="dr-num-col">5 \/ 7<\/td><td role="cell" class="dr-num-col">30000<\/td><\/tr>\s*<tr role="row"><td role="cell" class="dr-num-col">2<\/td><td role="cell">And on ARM\?<\/td><td role="cell">small<\/td><td role="cell" class="dr-num-col">1<\/td><td role="cell" class="dr-num-col">3 \/ 3<\/td><td role="cell" class="dr-num-col">not recorded<\/td>/)
})

test('text from the run is escaped, and CSS with braces renders as written', () => {
  const html = render(report({ title: 'Runners <script>alert(1)</script>' }), state(), { css: '@media print{a{color:red}}' })

  assert.match(html, /<h1 class="dr-title">Runners &lt;script&gt;alert\(1\)&lt;\/script&gt;<\/h1>/)
  assert.match(html, /@media print\{a\{color:red\}\}/)
})
