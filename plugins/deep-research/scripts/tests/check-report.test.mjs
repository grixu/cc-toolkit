import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkReport, syncFromState } from '../check-report.mjs'
import { tempDir, writeJson } from './helpers.mjs'
import { report, state } from './report-fixtures.mjs'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'check-report.mjs')

const fixture = (name) => JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', name), 'utf8'))
const RENDER = join(dirname(fileURLToPath(import.meta.url)), '..', 'render.mjs')
const numericMismatches = (candidate) => checkReport(candidate, state()).warnings.filter((found) => found.code === 'numeric-mismatch')

const codes = (candidate, against = state(), options) => {
  const { problems, warnings } = checkReport(syncFromState(candidate, against), against, options)
  return [...problems, ...warnings].map((found) => found.code)
}

const mismatchedTable = () => ({
  caption: 'Prices', criteriaLabel: 'Runner', options: [{ name: 'Price per minute' }, { name: 'Billing' }],
  rows: [{ label: 'Linux 2-core runner', cells: ['$0.008 per minute [1]', 'per minute [1]'] }, { label: 'Windows', cells: ['$0.010 per minute [1]', 'per minute [1]'] }],
  notes: [],
})

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const UNESCAPED_QUOTES = join(FIXTURES, 'unescaped-quotes-report.json.txt')
const runCheck = (outDir, ...flags) => JSON.parse(execFileSync('node', [SCRIPT, outDir, ...flags], { encoding: 'utf8' }))
const recordedCheck = (outDir) => JSON.parse(readFileSync(join(outDir, 'checks', 'report.json'), 'utf8'))

const runWithUnescapedQuotes = () => {
  const outDir = tempDir()
  writeJson(join(outDir, 'state.json'), state())
  copyFileSync(UNESCAPED_QUOTES, join(outDir, 'report.json'))
  return outDir
}

const replay = (candidate) => {
  const outDir = tempDir()
  writeJson(join(outDir, 'state.json'), state())
  writeJson(join(outDir, 'report.json'), candidate)

  const checked = JSON.parse(execFileSync('node', [SCRIPT, outDir, '--sync'], { encoding: 'utf8' }))
  const rendered = JSON.parse(execFileSync('node', [RENDER, join(outDir, 'report.json'), '--out', join(outDir, 'report.html')], { encoding: 'utf8' }))
  return { checked, rendered, html: readFileSync(join(outDir, 'report.html'), 'utf8') }
}

test('a report that cites verified claims in every section passes', () => {
  assert.deepEqual(checkReport(syncFromState(report(), state()), state()), { ok: true, problems: [], warnings: [] })
})

test('sync lists only the cited sources, under their ids from the state, and fills method, follow-ups and date', () => {
  const synced = syncFromState(report({ sources: [{ n: 9, url: 'https://made-up.example' }], method: { size: 'huge' } }), state())

  assert.deepEqual(synced.sources.map((source) => [source.n, source.url]), [[1, 'https://docs.github.com/en/billing/pricing'], [2, 'https://github.blog/changelog/pricing']])
  assert.equal(synced.method.size, 'small')
  assert.deepEqual(synced.followUps.map((followUp) => followUp.question), ['What do larger runners cost?', 'What do ARM runners cost?', 'How is storage billed?'])
  assert.equal(synced.date, '2026-12-21')
  assert.equal(synced.question, 'What do GitHub-hosted runners cost?')
})

test('a citation of an unknown source, or of a source with no verified claim, is a problem', () => {
  const unknown = report({ answer: { ...report().answer, points: ['Larger runners cost more [7].'] } })
  const unverified = report({ answer: { ...report().answer, points: ['Prices will double in 2027 [3].'] } })

  assert.deepEqual(codes(unknown), ['unresolved-citation'])
  assert.deepEqual(codes(unverified), ['cites-unverified-source'])
})

test('a sub-question without a finding, a finding for no sub-question and an uncited finding are problems', () => {
  const missing = report({ findings: [report().findings[0]] })
  const extra = report({ findings: [...report().findings, { id: 'q9', question: 'Extra?', short: 'Yes [1].', body: '' }] })
  const uncited = report({ findings: [report().findings[0], { ...report().findings[1], short: 'Prices dropped.', body: '<p>In January.</p>' }] })

  assert.deepEqual(codes(missing), ['missing-finding'])
  assert.deepEqual(codes(extra), ['unknown-finding'])
  assert.deepEqual(codes(uncited), ['uncited-finding'])
})

test('a key figure must name a verified claim and state that claim\'s number', () => {
  const figure = report().answer.figures[0]
  const withFigure = (changes) => report({ answer: { ...report().answer, figures: [{ ...figure, ...changes }] } })

  assert.deepEqual(codes(withFigure({ claim: 'C4' })), ['unverified-figure'])
  assert.deepEqual(codes(withFigure({ value: 0.008 })), ['figure-value-mismatch'])
  assert.deepEqual(codes(withFigure({ claim: 'C2', value: 0.01, display: '$0.010/min' })), [])
})

const releaseState = () => state({ claims: [...state().claims, { id: 'C5', sub_question: 'q2', source: 2, status: 'verified', text: 'Runner version 2.331.0 was released on 8 December 2026; support for the 2.33 line ends 2031-10.', quote: 'v2.331.0, released December 8, 2026' }] })
const releaseFigure = (value, display) => report({ answer: { ...report().answer, figures: [{ label: 'Release', value, display, claim: 'C5', note: 'From the changelog [2].' }] } })

test('a key figure may be a date its claim states, however the claim and the display write it', () => {
  assert.deepEqual(codes(releaseFigure('2026-12-08', '8 Dec 2026'), releaseState()), [])
  assert.deepEqual(codes(releaseFigure('2026-12-08', 'Dec. 8, 2026'), releaseState()), [])
  assert.deepEqual(codes(releaseFigure('2026-12', 'December 2026'), releaseState()), [])
  assert.deepEqual(codes(releaseFigure('2031-10', 'Oct 2031'), releaseState()), [])
})

test('a date figure with another day or month than its claim, or shown as something else, is a mismatch', () => {
  assert.deepEqual(codes(releaseFigure('2026-12-09', '9 Dec 2026'), releaseState()), ['figure-value-mismatch'])
  assert.deepEqual(codes(releaseFigure('2031-11', 'Nov 2031'), releaseState()), ['figure-value-mismatch'])
  assert.deepEqual(codes(releaseFigure('2031-10-01', '1 Oct 2031'), releaseState()), ['figure-value-mismatch'])
  assert.deepEqual(codes(releaseFigure('2026-12-08', '18 Dec 2026'), releaseState()), ['figure-display-mismatch'])
  assert.deepEqual(codes(releaseFigure('2026-12-08', 'Runner 2.331.0'), releaseState()), ['figure-display-mismatch'])
})

test('a key figure may be a version its claim names, as a whole and nothing shorter or longer', () => {
  assert.deepEqual(codes(releaseFigure('2.331.0', 'Runner 2.331.0'), releaseState()), [])
  assert.deepEqual(codes(releaseFigure('2.331.1', 'Runner 2.331.1'), releaseState()), ['figure-value-mismatch'])
  assert.deepEqual(codes(releaseFigure('2.331', 'Runner 2.331'), releaseState()), ['figure-value-mismatch'])
  assert.deepEqual(codes(releaseFigure('2.331.0', 'Runner 2.331.01'), releaseState()), ['figure-display-mismatch'])
})

test('a date or a version wrapped as a claim\'s value in prose, or set in a table cell, is checked like a key figure', () => {
  const wrapped = (value, shown) => report({ answer: { ...report().answer, points: ['Support ends <data value="' + value + '" data-claim="C5">' + shown + '</data> [2].'] } })
  const table = (value) => ({ id: 'release-table', kind: 'compare-table', title: 'Releases', source_ids: ['S2'], columns: ['Newest', 'Dropped'], rows: [{ label: 'Version', cells: [{ value, claim_id: 'C5', source_ids: ['S2'] }, { value: 'January 2026', claim_id: 'C3', source_ids: ['S2'] }] }] })
  const placed = (value) => report({ figureSpecs: [table(value)], findings: [report().findings[0], { ...report().findings[1], body: '<p>Releases [2].</p><p>{{figure:release-table}}</p>' }] })

  assert.deepEqual(codes(wrapped('2031-10', 'October 2031'), releaseState()), [])
  assert.deepEqual(codes(wrapped('2031-12', 'December 2031'), releaseState()), ['figure-value-mismatch'])
  assert.deepEqual(codes(placed('2.331.0'), releaseState()), [])
  assert.deepEqual(codes(placed('2.331.4'), releaseState()), ['figure-value-mismatch'])
})

test('a key figure and a wrapped number must show the reader the number that was verified', () => {
  const figure = report().answer.figures[0]
  const shown = (display) => report({ answer: { ...report().answer, figures: [{ ...figure, display }] } })
  const wrapped = report({ answer: { ...report().answer, points: ['Linux costs <data value="0.006" data-claim="C1">$0.06</data> per minute [1].'] } })

  assert.deepEqual(codes(shown('$0.06/min')), ['figure-display-mismatch'])
  assert.deepEqual(codes(shown('about half a cent')), ['figure-display-mismatch'])
  assert.deepEqual(codes(wrapped), ['figure-display-mismatch'])
})

test('a link that runs script, an event handler and a style attribute are refused in prose', () => {
  const withBody = (body) => report({ findings: [{ ...report().findings[0], body }, report().findings[1]] })

  assert.deepEqual(codes(withBody('<p>See <a href="javascript:alert(1)">the price</a> [1].</p>')), ['disallowed-html'])
  assert.deepEqual(codes(withBody('<p>See <a href="java&#9;script:alert(1)">the price</a> [1].</p>')), ['disallowed-html'])
  assert.deepEqual(codes(withBody('<p onclick="alert(1)">Price [1].</p>')), ['disallowed-html'])
  assert.deepEqual(codes(withBody('<p style="position:fixed">Price [1].</p>')), ['disallowed-html'])
  assert.deepEqual(codes(withBody('<p>See <a href=https://example.com>the price</a> [1].</p>')), ['disallowed-html'])
  assert.deepEqual(codes(withBody('<p>See <a href="https://docs.github.com/pricing">the price</a> [1].</p>')), [])
})

test('a source that answered 404 or 410 cannot be cited', () => {
  const gone = state({ sources: state().sources.map((listed) => (listed.n === 2 ? { ...listed, status: 410 } : { ...listed, status: 200 })) })

  assert.deepEqual([...new Set(codes(report(), gone))], ['cites-dead-source'])
})

test('fewer than three follow-ups is a warning, not a problem the writer could fix', () => {
  const short = state({ followups: [{ question: 'What do larger runners cost?', why: 'Not covered.' }] })

  const checked = checkReport(syncFromState(report(), short), short)

  assert.equal(checked.ok, true)
  assert.deepEqual(checked.warnings.map((warning) => warning.code), ['few-follow-ups'])
})

test('a number wrapped as a claim\'s value in prose must be that verified claim\'s number', () => {
  const cell = (value, claim) => report({ answer: { ...report().answer, points: ['Linux costs <data value="' + value + '" data-claim="' + claim + '">$' + value + '</data> per minute [1].'] } })

  assert.deepEqual(codes(cell('0.006', 'C1')), [])
  assert.deepEqual(codes(cell('0.008', 'C1')), ['claim-value-conflict', 'figure-value-mismatch'])
  assert.deepEqual(codes(cell('2', 'C4')), ['unverified-figure'])
  assert.deepEqual(codes(report({ answer: { ...report().answer, points: ['Linux costs <data data-claim="C1" value="0.008">$0.008</data> [1].'] } })), ['disallowed-html'])
})

test('gaps the run left open must show up as open questions', () => {
  const open = state({ open_gaps: ['What changed recently? \u2014 nothing verified'] })

  assert.deepEqual(codes(report(), open), ['missing-open-questions'])
  assert.deepEqual(codes(report({ openQuestions: [{ question: 'What changed recently?', why: 'No primary source found.' }] }), open), [])
})

test('a bottom line and a key figure whose number differs from the comparison table are each a numeric mismatch', () => {
  assert.deepEqual(codes(report({ compare: mismatchedTable() })), ['numeric-mismatch', 'numeric-mismatch'])
})

test('a number that differs from the table or from its claim is a warning with a fix, and the report still passes', () => {
  const offClaim = report({ answer: { ...report().answer, figures: [{ ...report().answer.figures[0], value: 0.008, display: '$0.008/min' }] } })
  const verdict = (candidate) => {
    const { ok, problems, warnings } = checkReport(syncFromState(candidate, state()), state())
    return [ok, problems, warnings.map((warning) => [warning.code, typeof warning.fix])]
  }

  assert.deepEqual(verdict(report({ compare: mismatchedTable() })), [true, [], [['numeric-mismatch', 'string'], ['numeric-mismatch', 'string']]])
  assert.deepEqual(verdict(offClaim), [true, [], [['figure-value-mismatch', 'string']]])
})

test('a report with a number mismatch is rendered with the possible inconsistency named in its method notes', () => {
  const outDir = tempDir()
  writeJson(join(outDir, 'state.json'), state())
  writeJson(join(outDir, 'report.json'), report({ compare: mismatchedTable() }))

  const printed = JSON.parse(execFileSync('node', [SCRIPT, outDir, '--sync', '--codes'], { encoding: 'utf8' }))
  execFileSync('node', [RENDER, join(outDir, 'report.json'), '--out', join(outDir, 'report.html')])
  const html = readFileSync(join(outDir, 'report.html'), 'utf8')

  assert.deepEqual(printed, { ok: true, problems: [], warnings: [{ code: 'numeric-mismatch', path: 'answer' }, { code: 'numeric-mismatch', path: 'answer' }] })
  assert.match(html, /Possible inconsistencies[^<]*\$0\.006 per minute[^<]*\$0\.008 per minute/)
})

test('a plan\'s included minutes in the cost row are not held against the monthly volume the row is worked out for', () => {
  const planAllowance = report({
    answer: { ...report().answer, points: ['Cost at 10,000 minutes. Linux costs $0.006 per minute [1], so $60 (computed).'] },
    compare: {
      caption: 'Runner options', criteriaLabel: 'Aspect', options: [{ name: 'GitHub-hosted' }, { name: 'Managed runners' }],
      rows: [{ label: 'Effective cost at 10,000 Linux minutes per month', cells: ['$0.006 per minute [1], so $60 (computed).', 'The $200 Startup plan includes 20,000 minutes [1].'] }],
      notes: [],
    },
  })
  const { checked, rendered, html } = replay(planAllowance)

  assert.deepEqual([checked.ok, checked.problems, checked.warnings, rendered.ok], [true, [], [], true])
  assert.doesNotMatch(html, /Possible inconsistencies/)
})

test('a tier price the answer quotes from the row\'s tier list is not held against the row\'s base price', () => {
  const tierList = report({
    answer: { ...report().answer, bottomLine: 'Control plane pricing is $0.10 per cluster-hour on EKS [1] and GKE [1], and EKS tiers add $1.65 to $13.90 per cluster-hour [1].' },
    compare: {
      caption: 'Kubernetes', criteriaLabel: 'Aspect', options: [{ name: 'Amazon EKS' }, { name: 'Google GKE' }],
      rows: [{ label: 'Control-plane pricing', cells: ['$0.10 per cluster-hour [1]. Provisioned tiers add $1.65 (XL) or $13.90 (8XL) per cluster-hour [1].', '$0.10 per cluster-hour [1].'] }],
      notes: [],
    },
  })
  const { checked, rendered, html } = replay(tierList)

  assert.deepEqual([checked.ok, checked.problems, checked.warnings, rendered.ok], [true, [], [], true])
  assert.doesNotMatch(html, /Possible inconsistencies/)
})

test('a number the row states at another rate is still a mismatch', () => {
  const transfer = (cell) => report({
    answer: { ...report().answer, points: ['Data transfer pricing is $0.10 per GB [1].'] },
    compare: { caption: 'Network', criteriaLabel: 'Criterion', options: [{ name: 'Price' }, { name: 'Billing' }], rows: [{ label: 'Data transfer pricing', cells: [cell, 'metered [1]'] }], notes: [] },
  })

  assert.deepEqual(codes(transfer('A gateway costs $0.10 per hour, and transfer $0.12 per GB [1].')), ['numeric-mismatch'])
  assert.deepEqual(codes(transfer('Transfer costs $0.12 per GB in the first tier and $0.10 (next tier) per GB after it [1].')), [])
})

test('one claim stated with two values holds the report back, because the page cannot be rendered', () => {
  const cell = '<data value="0.008" data-claim="C1">$0.008</data> per minute [1]'
  const compare = { caption: 'Prices', criteriaLabel: 'Runner', options: [{ name: 'Price' }, { name: 'Billing' }], rows: [{ label: 'Linux', cells: [cell, 'per minute [1]'] }], notes: [] }

  const checked = checkReport(syncFromState(report({ compare }), state()), state())

  assert.deepEqual([checked.ok, checked.problems.map((found) => found.code)], [false, ['claim-value-conflict']])
})

test('beside a tier list, a price the row states nowhere is still a mismatch', () => {
  const pricing = (answerPrice) => report({
    answer: { ...report().answer, points: ['The EKS control plane costs ' + answerPrice + ' per cluster-hour [1].'] },
    compare: {
      caption: 'Managed Kubernetes', criteriaLabel: 'Criterion', options: [{ name: 'Amazon EKS' }, { name: 'Google GKE' }],
      rows: [{ label: 'Control plane pricing', cells: ['$0.10 per cluster-hour [1]. Provisioned tiers add $1.65 (XL) or $13.90 (8XL) per cluster-hour [1].', '$0.12 per cluster-hour [1].'] }],
      notes: [],
    },
  })

  assert.deepEqual(codes(pricing('$13.90')), [])
  assert.deepEqual(codes(pricing('$0.20')), ['numeric-mismatch'])
})

test('rates in the answer beside monthly totals computed from them, in the points and in a "(computed)" table row, are no mismatch', () => {
  const liveRun = fixture('computed-totals-report.json')

  assert.deepEqual(numericMismatches(liveRun), [])
})

test('a claimed rate that differs from the table is still a mismatch in a report that also holds computed totals', () => {
  const liveRun = fixture('computed-totals-report.json')
  const [hostedRate, ...otherFigures] = liveRun.answer.figures
  const drifted = { ...liveRun, answer: { ...liveRun.answer, figures: [{ ...hostedRate, display: '$0.008/min' }, ...otherFigures] } }

  assert.deepEqual(numericMismatches(drifted).map((found) => found.path), ['answer'])
})

test('a claimed number that shares a table sentence with a computed one still counts as stated in the table', () => {
  const liveRun = fixture('computed-totals-report.json')
  const figures = liveRun.answer.figures.map((figure) => (figure.claim === 'C112' ? { ...figure, label: 'Linux x64 price of an AWS c7i.large' } : figure))

  assert.deepEqual(numericMismatches({ ...liveRun, answer: { ...liveRun.answer, figures } }), [])
})

test('a support window stated for one product is not held against another product\'s window in the same row', () => {
  const windows = (aksCell) => report({
    answer: { ...report().answer, points: ['EKS standard support lasts 14 months [1].', 'For the support window, AKS supports each GA version for 12 months [1].'] },
    compare: {
      caption: 'Managed Kubernetes', criteriaLabel: 'Criterion', options: [{ name: 'Amazon EKS' }, { name: 'Azure AKS' }],
      rows: [{ label: 'Versions and support window', cells: ['Standard support lasts 14 months and extended support 12 more [1].', aksCell] }],
      notes: [],
    },
  })

  assert.deepEqual(codes(windows('12 months per GA version [1].')), [])
  assert.deepEqual(codes(windows('Each GA version is supported for 18 months [1].')), ['numeric-mismatch'])
})

test('a monthly price is compared with monthly prices only, never with the yearly one in the same row', () => {
  const teamPlan = (cell) => report({
    answer: { ...report().answer, points: ['The Team plan costs $18 per month [1].'] },
    compare: { caption: 'Plans', criteriaLabel: 'Plan', options: [{ name: 'Price' }, { name: 'Billing' }], rows: [{ label: 'Team plan costs', cells: [cell, 'per seat [1]'] }], notes: [] },
  })

  assert.deepEqual(codes(teamPlan('$216 per year [1]')), [])
  assert.deepEqual(codes(teamPlan('$20 per month, or $216 per year [1]')), ['numeric-mismatch'])
  assert.deepEqual(codes(teamPlan('$20 [1]')), ['numeric-mismatch'])
})

test('a comparison row needs one cell per option and at most one recommended option', () => {
  const compare = { caption: 'Prices', criteriaLabel: 'Runner', options: [{ name: 'Linux', recommended: true }, { name: 'Windows', recommended: true }], rows: [{ label: 'Price', cells: ['$0.006 per minute [1]'] }], notes: [] }

  assert.deepEqual(codes(report({ compare })), ['compare-shape', 'compare-shape'])
})

test('prose may hold only the allowed tags, and a figure marker only as {{figure:id}}', () => {
  const scripted = report({ findings: [{ ...report().findings[0], body: '<p>Price [1].</p><script>alert(1)</script><table></table>' }, report().findings[1]] })
  const miswritten = report({ findings: [{ ...report().findings[0], body: '<p>Price [1].</p><p>{{ figure: runner-price }}</p>' }, report().findings[1]] })

  assert.deepEqual(codes(scripted), ['disallowed-html', 'disallowed-html'])
  assert.deepEqual(codes(miswritten), ['miswritten-figure-marker'])
})

test('a figure marker outside a finding body is a problem, since only a finding body draws its figure', () => {
  const spec = { id: 'runner-price', kind: 'hbar', title: 'Runner price per minute', unit: 'USD/min', accent: 'Linux', source_ids: ['S1'], data: [{ label: 'Linux', value: 0.006, claim_id: 'C1', source_ids: ['S1'] }, { label: 'Windows', value: 0.01, claim_id: 'C2', source_ids: ['S1'] }] }
  const inPoint = report({ figureSpecs: [spec], answer: { ...report().answer, points: ['Windows costs $0.010 per minute [1]. {{figure:runner-price}}'] } })

  assert.deepEqual(codes(inPoint), ['figure-outside-finding', 'figure-without-marker'])
})

test('braces a page wrote are text, not a problem of the report', () => {
  const quoted = report({ findings: [{ ...report().findings[0], body: '<p>The docs write {{runner.price}} and {"a": {"b": 1}} [1].</p>' }, report().findings[1]] })

  assert.deepEqual(codes(quoted), [])
})

test('a figure draws only verified numbers, from its listed sources, and is placed in a finding', () => {
  const spec = { id: 'runner-price', kind: 'hbar', title: 'Runner price per minute', unit: 'USD/min', accent: 'Linux', source_ids: ['S1'], data: [{ label: 'Linux', value: 0.006, claim_id: 'C1', source_ids: ['S1'] }, { label: 'Windows', value: 0.01, claim_id: 'C2', source_ids: ['S1'] }] }
  const placed = (changes) => report({ figureSpecs: [{ ...spec, ...changes }], findings: [{ ...report().findings[0], body: '<p>Prices [1].</p><p>{{figure:runner-price}}</p>' }, report().findings[1]] })

  assert.deepEqual(codes(placed({})), [])
  assert.deepEqual(codes(report({ figureSpecs: [spec] })), ['figure-without-marker'])
  assert.deepEqual(codes(placed({ data: [{ ...spec.data[0], value: 0.6 }] })), ['figure-value-mismatch'])
  assert.deepEqual(codes(placed({ data: [{ ...spec.data[0], claim_id: 'C4' }] })), ['unverified-figure'])
  assert.deepEqual(codes(placed({ data: [{ ...spec.data[0], source_ids: ['S2'] }] })), ['figure-source'])
  assert.deepEqual(codes(placed({ source_ids: ['S3'] })), ['figure-source', 'figure-source', 'figure-source'])
  assert.deepEqual(codes(placed({ unit: '' })), ['figure-shape'])
  assert.deepEqual(codes(placed({ source_ids: ['S1', 'S2'], data: [{ ...spec.data[0], source_ids: ['S2'] }] })), ['figure-source'])
  assert.deepEqual(codes(placed({ kind: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [{ from: 'a', to: 'b' }], accent: undefined })), ['figure-shape'])
})

test('a chart label too wide for its figure is a warning, and the report still passes', () => {
  const data = [{ label: 'AKS Standard/Premium with availability zones', value: 0.006, claim_id: 'C1', source_ids: ['S1'] }, { label: 'Windows', value: 0.01, claim_id: 'C2', source_ids: ['S1'] }]
  const bars = { id: 'runner-price', kind: 'hbar', title: 'Runner price per minute', unit: 'USD/min', source_ids: ['S1'], data }
  const months = ['Jan', 'Feb'].map((month, index) => ({ ...data[index], label: month + ' of a very long and wordy fiscal reporting period', series: 'Linux' }))
  const line = { ...bars, kind: 'line', data: months, series: ['Linux'] }
  const checked = (spec) => checkReport(syncFromState(report({ figureSpecs: [spec], findings: [{ ...report().findings[0], body: '<p>Prices [1].</p><p>{{figure:runner-price}}</p>' }, report().findings[1]] }), state()), state())

  assert.deepEqual([checked(bars).ok, checked(bars).problems, checked(bars).warnings.map((warning) => [warning.code, warning.path])], [true, [], [['figure-label', 'figureSpecs[0]']]])
  assert.deepEqual([checked(line).ok, checked(line).problems, checked(line).warnings.map((warning) => warning.code)], [true, [], ['figure-label']])
})

const BAR_CHART = { id: 'runner-price', kind: 'hbar', title: 'Runner price per minute', unit: 'USD/min', accent: 'Linux', source_ids: ['S1'], data: [{ label: 'Linux', value: 0.006, claim_id: 'C1', source_ids: ['S1'] }, { label: 'Windows', value: 0.01, claim_id: 'C2', source_ids: ['S1'] }] }

const runWithFigure = (spec, body = '<p>Prices [1].</p><p>{{figure:runner-price}}</p><p>Billing is per minute [1].</p>') => {
  const outDir = tempDir()
  writeJson(join(outDir, 'state.json'), state())
  writeJson(join(outDir, 'report.json'), report({ figureSpecs: spec ? [spec] : [], findings: [{ ...report().findings[0], body }, report().findings[1]] }))
  return outDir
}
const savedReport = (outDir) => JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf8'))
const omissionNotes = (saved) => saved.method.notes.filter((note) => note.startsWith('Figure omitted'))

test('a figure with an accent that matches nothing holds the report back until the repair pass has had its turn', () => {
  const outDir = runWithFigure({ ...BAR_CHART, accent: '2030' })

  const printed = runCheck(outDir, '--sync', '--codes')

  assert.deepEqual(printed, { ok: false, problems: [{ code: 'figure-shape', path: 'figureSpecs[0]' }], warnings: [] })
  assert.equal(savedReport(outDir).figureSpecs.length, 1)
})

test('a figure still broken after the repair pass is left out with the reason in the method notes, and the report checks and renders', () => {
  const outDir = runWithFigure({ ...BAR_CHART, accent: '2030' })

  const printed = runCheck(outDir, '--sync', '--codes', '--recover')
  execFileSync('node', [RENDER, join(outDir, 'report.json'), '--out', join(outDir, 'report.html')], { encoding: 'utf8' })
  const saved = savedReport(outDir)
  const html = readFileSync(join(outDir, 'report.html'), 'utf8')

  assert.deepEqual(printed, { ok: true, problems: [], warnings: [{ code: 'figure-omitted', path: 'figureSpecs' }] })
  assert.deepEqual(saved.figureSpecs, [])
  assert.equal(saved.findings[0].body, '<p>Prices [1].</p><p>Billing is per minute [1].</p>')
  assert.deepEqual(omissionNotes(saved), ['Figure omitted (runner-price): accent: accent "2030" matches no label.'])
  assert.match(html, /Figure omitted \(runner-price\)/)
  assert.doesNotMatch(html, /fig-runner-price/)
})

test('a figure with a number from an unverified claim, one placed nowhere and a marker without a spec are each left out', () => {
  const unverified = runWithFigure({ ...BAR_CHART, data: [{ ...BAR_CHART.data[0], claim_id: 'C4' }, BAR_CHART.data[1]] })
  const unplaced = runWithFigure(BAR_CHART, '<p>Prices [1].</p>')
  const specless = runWithFigure(null)

  const verdicts = [unverified, unplaced, specless].map((outDir) => runCheck(outDir, '--sync', '--codes', '--recover'))

  assert.deepEqual(verdicts.map(({ ok, warnings }) => [ok, warnings.map((warning) => warning.code)]), [[true, ['figure-omitted']], [true, ['figure-omitted']], [true, ['figure-omitted']]])
  assert.deepEqual([unverified, unplaced, specless].map((outDir) => [savedReport(outDir).figureSpecs.length, /\{\{figure:/.test(JSON.stringify(savedReport(outDir))), omissionNotes(savedReport(outDir)).length]), [[0, false, 1], [0, false, 1], [0, false, 1]])
})

test('only the broken figure is left out: a sound one beside it stays, and so does its marker', () => {
  const sound = { ...BAR_CHART, id: 'sound-price' }
  const outDir = runWithFigure(null, '<p>Prices [1].</p><p>{{figure:runner-price}}</p><p>{{figure:sound-price}}</p>')
  writeJson(join(outDir, 'report.json'), { ...savedReport(outDir), figureSpecs: [{ ...BAR_CHART, accent: '2030' }, sound] })

  runCheck(outDir, '--sync', '--codes', '--recover')

  assert.deepEqual(savedReport(outDir).figureSpecs.map((spec) => spec.id), ['sound-price'])
  assert.equal(savedReport(outDir).findings[0].body, '<p>Prices [1].</p><p>{{figure:sound-price}}</p>')
})

test('the note about a figure left out survives the next check of the report', () => {
  const outDir = runWithFigure({ ...BAR_CHART, accent: '2030' })
  runCheck(outDir, '--sync', '--codes', '--recover')

  const printed = runCheck(outDir, '--sync', '--codes')

  assert.deepEqual(printed, { ok: true, problems: [], warnings: [] })
  assert.equal(omissionNotes(savedReport(outDir)).length, 1)
})

test('a marker whose id no spec can carry goes with its figure instead of staying as stray braces', () => {
  const outDir = runWithFigure({ ...BAR_CHART, id: 'Runner_Price' }, '<p>Prices [1].</p><p>{{figure:Runner_Price}}</p>')

  const printed = runCheck(outDir, '--sync', '--codes', '--recover')

  assert.deepEqual([printed.ok, printed.problems], [true, []])
  assert.equal(savedReport(outDir).findings[0].body, '<p>Prices [1].</p>')
})

test('a figure marked only outside a finding body is left out under recovery, with its marker', () => {
  const outDir = runWithFigure(BAR_CHART, '<p>Prices [1].</p>')
  writeJson(join(outDir, 'report.json'), { ...savedReport(outDir), answer: { ...report().answer, points: ['Windows costs $0.010 per minute [1]. {{figure:runner-price}}'] } })

  const printed = runCheck(outDir, '--sync', '--codes', '--recover')

  assert.deepEqual(printed, { ok: true, problems: [], warnings: [{ code: 'figure-omitted', path: 'figureSpecs' }] })
  assert.deepEqual(savedReport(outDir).answer.points, ['Windows costs $0.010 per minute [1]. '])
})

test('a figure of an earlier run that no longer passes is left out of the extended report without counting as a rewritten finding', () => {
  const outDir = runWithFigure({ ...BAR_CHART, accent: '2030' })
  writeJson(join(outDir, 'snapshots', 'report-run1.json'), { ...savedReport(outDir), figureSpecs: [BAR_CHART] })

  const printed = runCheck(outDir, '--sync', '--codes', '--recover')

  assert.deepEqual(printed, { ok: true, problems: [], warnings: [{ code: 'figure-omitted', path: 'figureSpecs' }] })
})

test('the note about a figure left out goes once the figure is back in the report', () => {
  const outDir = runWithFigure({ ...BAR_CHART, accent: '2030' })
  runCheck(outDir, '--sync', '--codes', '--recover')
  const omitted = savedReport(outDir)
  writeJson(join(outDir, 'report.json'), { ...omitted, figureSpecs: [BAR_CHART], findings: [{ ...omitted.findings[0], body: '<p>Prices [1].</p><p>{{figure:runner-price}}</p>' }, omitted.findings[1]] })

  const printed = runCheck(outDir, '--sync', '--codes')

  assert.deepEqual(printed, { ok: true, problems: [], warnings: [] })
  assert.deepEqual(omissionNotes(savedReport(outDir)), [])
})

test('leaving a broken figure out does not let a problem of the report itself through', () => {
  const outDir = runWithFigure({ ...BAR_CHART, accent: '2030' }, '<p>Prices [9].</p><p>{{figure:runner-price}}</p>')

  const printed = runCheck(outDir, '--sync', '--codes', '--recover')

  assert.equal(printed.ok, false)
  assert.equal(printed.problems.some((found) => found.code === 'figure-shape'), false)
  assert.equal(printed.problems.length > 0, true)
})

test('a table cell written as text still has to state its claim\'s number', () => {
  const table = (value) => ({ id: 'price-table', kind: 'compare-table', title: 'Prices', source_ids: ['S1'], columns: ['Linux', 'Windows'], rows: [{ label: 'Price', cells: [{ value, claim_id: 'C1', source_ids: ['S1'] }, { value: 0.01, claim_id: 'C2', source_ids: ['S1'] }] }] })
  const placed = (value) => report({ figureSpecs: [table(value)], findings: [{ ...report().findings[0], body: '<p>Prices [1].</p><p>{{figure:price-table}}</p>' }, report().findings[1]] })

  assert.deepEqual(codes(placed('$0.006')), [])
  assert.deepEqual(codes(placed('$0.06')), ['figure-value-mismatch'])
})

test('an extended report keeps every earlier finding and what it said, and lists no finding twice', () => {
  const kept = report().findings[0]
  const dropped = { findings: [kept, { id: 'q0', body: '<p>Gone.</p>' }] }
  const rewritten = { findings: [{ ...kept, body: '<p>Linux 2-core runners cost $0.008 per minute [1].</p>' }] }
  const extended = report({ findings: [{ ...kept, body: kept.body + '<p>ARM is cheaper [1].</p>' }, report().findings[1]] })
  const twice = report({ findings: [...report().findings, report().findings[1]] })

  assert.deepEqual(codes(report(), state(), { priorReport: dropped }), ['dropped-prior-finding'])
  assert.deepEqual(codes(report(), state(), { priorReport: rewritten }), ['changed-prior-finding'])
  assert.deepEqual(codes(extended, state(), { priorReport: { findings: [kept] } }), [])
  assert.deepEqual(codes(twice), ['duplicate-finding'])
})

test('a report without a bottom line or with a body cut mid-sentence is incomplete', () => {
  const noAnswer = report({ answer: { bottomLine: '', figures: [], points: [] } })

  assert.deepEqual(codes(noAnswer), ['missing-section'])
})

test('the command prints codes and paths only when asked, and leaves the messages in a file for the repair', () => {
  const outDir = tempDir()
  writeJson(join(outDir, 'state.json'), state())
  writeJson(join(outDir, 'report.json'), report({ answer: { ...report().answer, points: ['Prices will double in 2027 [3].'] } }))

  const printed = JSON.parse(execFileSync('node', [SCRIPT, outDir, '--sync', '--codes'], { encoding: 'utf8' }))
  const recorded = JSON.parse(readFileSync(join(outDir, 'checks', 'report.json'), 'utf8'))

  assert.deepEqual(printed, { ok: false, problems: [{ code: 'cites-unverified-source', path: 'answer.points[0]' }], warnings: [] })
  assert.equal(recorded.problems[0].code, 'cites-unverified-source')
  assert.equal(typeof recorded.problems[0].fix, 'string')
})

test('a total computed from verified numbers passes in a point, a finding body and a plain compare cell', () => {
  const computed = '10,000 minutes \u00d7 $0.006 = $60 per month (computed) [1].'
  const candidate = report({
    answer: { ...report().answer, points: ['On Linux, ' + computed] },
    compare: { intro: 'Monthly cost at 10,000 minutes.', caption: 'Cost', criteriaLabel: 'Criterion', options: [{ name: 'Linux' }, { name: 'Windows' }], rows: [{ label: 'Monthly cost', cells: ['$60 (computed) [1]', '$100 (computed) [1]'] }], notes: [] },
    findings: [{ ...report().findings[0], body: '<p>' + computed + '</p>' }, report().findings[1]],
  })

  assert.deepEqual(codes(candidate), [])
})

test('a report with bare quotation marks fails with every place named in the check file, and none of its text printed', () => {
  const outDir = runWithUnescapedQuotes()

  const printed = runCheck(outDir, '--sync', '--codes')
  const recorded = recordedCheck(outDir)

  assert.equal(printed.ok, false)
  assert.deepEqual(printed.problems.map((found) => Object.keys(found)), Array(9).fill(['code', 'path']))
  assert.deepEqual([...new Set(printed.problems.map((found) => found.code))], ['invalid-json'])
  assert.deepEqual(recorded.problems.map((found) => found.line), [8, 8, 9, 9, 14, 14, 15, 16, 16])
  assert.deepEqual([recorded.problems[0].path, recorded.problems[0].column], ['report.json:8:21', 21])
  assert.match(recorded.problems[0].excerpt, /Windows, the "standard" runner/)
  assert.equal(typeof recorded.problems[0].fix, 'string')
})

test('recovery escapes the bare marks in code, keeps the file as written, and the report checks and renders', () => {
  const outDir = runWithUnescapedQuotes()

  const printed = runCheck(outDir, '--sync', '--codes', '--recover')
  execFileSync('node', [RENDER, join(outDir, 'report.json'), '--out', join(outDir, 'report.html')], { encoding: 'utf8' })
  const recovered = JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf8'))

  assert.deepEqual(printed, { ok: true, problems: [], warnings: [{ code: 'json-recovered', path: 'report.json' }] })
  assert.deepEqual(recovered.answer.points, ['Windows, the "standard" runner, costs $0.010 per minute [1].', 'The changelog calls the drop a "price cut", effective 1 January 2026 [2].'])
  assert.equal(recovered.findings[1].body, '<p>The new prices took effect on 1 January 2026 [2].</p>\n<p>The changelog files the change under "Billing": a price change [2].</p>')
  assert.equal(readFileSync(join(outDir, 'report.invalid.json'), 'utf8'), readFileSync(UNESCAPED_QUOTES, 'utf8'))
  assert.match(readFileSync(join(outDir, 'report.html'), 'utf8'), /hosted runner/)
})

test('a report cut off before its end stays invalid under recovery, untouched, with the place in the check file', () => {
  const outDir = tempDir()
  const cutOff = '{\n  "title": "Runner prices",\n  "answer": { "bottomLine": "A runner costs'
  writeJson(join(outDir, 'state.json'), state())
  writeFileSync(join(outDir, 'report.json'), cutOff)

  const printed = runCheck(outDir, '--sync', '--codes', '--recover')

  assert.deepEqual(printed, { ok: false, problems: [{ code: 'invalid-json', path: 'report.json:3:44' }], warnings: [] })
  assert.equal(recordedCheck(outDir).problems[0].line, 3)
  assert.equal(readFileSync(join(outDir, 'report.json'), 'utf8'), cutOff)
  assert.equal(existsSync(join(outDir, 'report.invalid.json')), false)
})

test('a missing report is recorded in the check file like any other problem', () => {
  const outDir = tempDir()
  writeJson(join(outDir, 'state.json'), state())

  const printed = runCheck(outDir, '--sync', '--codes')

  assert.deepEqual(printed, { ok: false, problems: [{ code: 'invalid-json', path: 'report.json' }], warnings: [] })
  assert.equal(recordedCheck(outDir).problems[0].code, 'invalid-json')
})

test('the syntax check tells whether the report parses before any state exists', () => {
  const broken = tempDir()
  copyFileSync(UNESCAPED_QUOTES, join(broken, 'report.json'))
  const sound = tempDir()
  writeJson(join(sound, 'report.json'), report())

  assert.equal(runCheck(broken, '--syntax', '--codes').problems[0].code, 'invalid-json')
  assert.equal(recordedCheck(broken).problems.length, 9)
  assert.deepEqual(runCheck(sound, '--syntax', '--codes'), { ok: true, problems: [], warnings: [] })
})

test('a report that does not parse still has the problems of its content listed, so one repair pass sees both', () => {
  const outDir = tempDir()
  const citingRefutedSource = readFileSync(UNESCAPED_QUOTES, 'utf8').replace('costs $0.010 per minute [1]', 'costs $0.010 per minute [3]')
  writeJson(join(outDir, 'state.json'), state())
  writeFileSync(join(outDir, 'report.json'), citingRefutedSource)

  const printed = runCheck(outDir, '--sync', '--codes')

  assert.deepEqual([...new Set(printed.problems.map((found) => found.code))], ['invalid-json', 'cites-unverified-source'])
  assert.equal(readFileSync(join(outDir, 'report.json'), 'utf8'), citingRefutedSource)
})
