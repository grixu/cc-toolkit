#!/usr/bin/env node
// Code checks of the report the synthesizer wrote, against the run's state.json.
//
//   node check-report.mjs <outDir> [--sync] [--codes] [--recover] [--syntax]
//
// --sync first fills the parts no model should type: the source list (the cited subset, ids as in state.json), the
// method block, the follow-ups, the question and the date. Prints { ok, problems: [{ code, path, message, fix }],
// warnings: [{ code, path, message, fix? }] }. Only a problem holds the report back: "ok" is true with warnings, and
// --sync lists the possible inconsistencies among them in the report's method notes. --codes prints each problem, and
// each warning a repair can act on, as { code, path } only, for a caller that must not read report text.
// A report.json that does not parse is the problem "invalid-json", one entry for each place, with its line, column and
// an excerpt. --recover then escapes the bare quotation marks and line breaks in code, keeps the file as written in
// report.invalid.json and checks the result. With --sync it also leaves out each figure that still fails its check,
// with the reason in the report's method notes. --syntax only tells whether the file parses and needs no state.json.
// Every run leaves its result in <outDir>/checks/report.json. Exit code is 0 whenever the check ran; the verdict is "ok".
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gradeReport } from '../evals/grade.mjs'
import { validate as validateFigure } from './figures/index.mjs'
import { ALLOWED_TAGS, sanitizeProse } from './lib/html.mjs'
import { parseReport, recoverReport } from './lib/report-json.mjs'
import { squash, stripTags } from './lib/text.mjs'

const VERIFIED = 'verified'
const CITATION_RE = /\[(\d+)\]/g
const FIGURE_MARKER_RE = /\{\{figure:([a-z0-9-]+)\}\}/g
const CLAIM_DATA_RE = /<data value="([^"]*)" data-claim="([^"]+)">([^<]*)/g
const FIGURE_KINDS = { hbar: 'chart', 'grouped-bar': 'chart', line: 'chart', 'compare-table': 'table', flow: 'flow' }
const DEAD_STATUSES = new Set([404, 410])
const MIN_FOLLOWUPS = 3
// These compare numbers by reading prose, so they can be wrong about a report that is right: they ask for a repair and
// a note to the reader, and never hold the report back.
const HEURISTIC_CODES = new Set(['numeric-mismatch', 'figure-value-mismatch', 'figure-display-mismatch'])
const INCONSISTENCY_NOTE = 'Possible inconsistencies, flagged by the automatic check and not confirmed: '
const LABEL_OVERFLOW = 'text/overflow'
const OMITTED_FIGURE_NOTE = 'Figure omitted'
const OMITTED_FIGURE_NOTE_RE = /^Figure omitted \(([^)]*)\)/
const SPEC_PATH_RE = /^figureSpecs\[(\d+)\]$/
const FINDING_BODY_PATH_RE = /^findings\[\d+\]\.body$/
// Any other braces are text from the report data, which renders as written.
const MISWRITTEN_MARKER_RE = /\{\{\s*figure\b/i
// Wider than FIGURE_MARKER_RE: a marker whose id no spec may carry has to go with the figure, or it stays in the text.
const PLACED_FIGURE_RE = /(?:<p>\s*)?\{\{figure:([^{}]*)\}\}(?:\s*<\/p>)?/g
const INVALID_REPORT_COPY = 'report.invalid.json'
const SYNTAX_FIX = 'Edit report.json at this place only: write a quotation mark inside a string as \\" and a line break as \\n, and leave every other character as it is.'
const COMPUTED_RE = /\([^()]*(?:computed|obliczon|wyliczon)[^()]*\)/i
const SENTENCE_END_RE = /(?<=[.!?])\s+(?=\S)/
const ISO_DATE_RE = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/
const ISO_DATES_RE = /(?<!\d)(\d{4})-(\d{2})(?:-(\d{2}))?(?!\d)/g
const MONTH_WORD = '(\\p{L}{3,12})\\.?'
const DAY_MONTH_YEAR_RE = new RegExp('(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\.?\\s+' + MONTH_WORD + ',?\\s+(\\d{4})(?!\\d)', 'gu')
const MONTH_DAY_YEAR_RE = new RegExp('(?<!\\p{L})' + MONTH_WORD + '\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)', 'gu')
const MONTH_YEAR_RE = new RegExp('(?<!\\p{L})' + MONTH_WORD + ',?\\s+(\\d{4})(?!\\d)', 'gu')
const MONTH_PREFIX_CHARS = 3
// English and Polish month names, told apart by their first three letters.
const MONTH_PREFIXES = [['jan', 'sty'], ['feb', 'lut'], ['mar'], ['apr', 'kwi'], ['may', 'maj'], ['jun', 'cze'], ['jul', 'lip'], ['aug', 'sie'], ['sep', 'wrz'], ['oct', 'pa\u017a', 'paz'], ['nov', 'lis'], ['dec', 'gru']]
const WORD_RUNS_ON_BEFORE_RE = /[\p{L}\d]$/u
// One letter may lead a number in: "v3.15.3" states 3.15.3.
const NUMBER_RUNS_ON_BEFORE_RE = /(?:\d\.?|\p{L}{2})$/u
const TOKEN_RUNS_ON_AFTER_RE = /^(?:[\p{L}\d]|\.\d)/u
const RATE_RE = /(?:\/|per\s)\s?([a-z]+)$/i
const PERIODS = [['month', /^(month|mies|mo$)/], ['year', /^(year|yr|rok)/]]

export function checkReport(report, state, { priorReport = null } = {}) {
  const context = new Context(report, state)
  const found = [
    ...checkSections(report, state),
    ...checkCitations(report, context),
    ...checkKeyFigures(report, context),
    ...checkCompare(report.compare),
    ...checkMarkup(report),
    ...checkClaimData(report, context),
    ...checkClaimValuesAgree(report),
    ...checkFigureSpecs(report, context),
    ...checkAppendOnly(report, priorReport),
    ...checkProjection(report),
  ]
  const problems = found.filter((item) => !isHeuristic(item))
  return { ok: problems.length === 0, problems, warnings: [...found.filter(isHeuristic), ...warningsOf(report)] }
}

function isHeuristic(found) {
  return HEURISTIC_CODES.has(found.code)
}

function warningsOf(report) {
  return [...followUpWarnings(report), ...list(report.figureSpecs).flatMap((spec, i) => labelWarnings(spec ?? {}, 'figureSpecs[' + i + ']'))]
}

// Code fills the follow-ups from the run's state, so a short list is nothing the writer or a repair pass can fix.
function followUpWarnings(report) {
  const count = list(report.followUps).length
  return count < MIN_FOLLOWUPS ? [{ code: 'few-follow-ups', path: 'followUps', message: 'The run proposed ' + count + ' follow-up question(s); ' + MIN_FOLLOWUPS + ' are expected.' }] : []
}

// Text too wide for a figure is cosmetic: a bar label is drawn shortened and any other figure is left out with a note
// in the method block, and neither is a reason to hold the report back.
function labelWarnings(spec, path) {
  const { errors, warnings } = validateFigure(spec)
  return [...errors.filter(isLabelOverflow), ...warnings].map((found) => problem('figure-label', path, (found.path ? found.path + ': ' : '') + found.message + '.', 'Shorten the text so it fits the figure.'))
}

function isLabelOverflow(error) {
  return error.code === LABEL_OVERFLOW
}

export function syncFromState(report, state) {
  const cited = citedSources(report)
  return {
    ...report,
    schema_version: 1,
    lang: state.lang,
    question: state.question,
    date: state.today,
    followUps: state.followups ?? [],
    sources: state.sources.filter((source) => cited.has(source.n)).map(({ n, title, url, tier, accessed }) => ({ n, title, url, tier, accessed })),
    method: { ...withOmittedFigureNotes(state.method ?? {}, report), runs: list(state.methods) },
  }
}

// The method block is rebuilt from the state, which never hears of a figure left out of the report. The note goes
// once a spec with that id is back.
function withOmittedFigureNotes(method, report) {
  const specIds = new Set(list(report.figureSpecs).map((spec) => spec?.id))
  const kept = list(report.method?.notes).filter((note) => {
    const omitted = String(note).match(OMITTED_FIGURE_NOTE_RE)
    return omitted && !specIds.has(omitted[1])
  })
  return kept.length ? { ...method, notes: [...list(method.notes), ...kept] } : method
}

export function citedSources(report) {
  const cited = new Set()
  for (const { html } of proseFields(report)) for (const match of html.matchAll(CITATION_RE)) cited.add(Number(match[1]))
  for (const spec of report.figureSpecs ?? []) for (const n of specSourceIds(spec)) cited.add(n)
  return cited
}

class Context {
  constructor(report, state) {
    this.sources = new Map(state.sources.map((source) => [source.n, source]))
    this.claims = new Map(state.claims.map((claim) => [claim.id, claim]))
    this.verified = state.claims.filter((claim) => claim.status === VERIFIED)
    this.backed = new Set(this.verified.map((claim) => claim.source))
    this.cited = citedSources(report)
  }

  verifiedClaim(id) {
    const claim = this.claims.get(id)
    return claim?.status === VERIFIED ? claim : null
  }
}

function problem(code, path, message, fix) {
  return { code, path, message, fix }
}

function proseFields(report) {
  const fields = []
  const add = (path, html) => typeof html === 'string' && fields.push({ path, html })

  add('answer.bottomLine', report.answer?.bottomLine)
  list(report.answer?.points).forEach((point, i) => add('answer.points[' + i + ']', point))
  list(report.answer?.figures).forEach((figure, i) => add('answer.figures[' + i + '].note', figure?.note))
  add('compare.intro', report.compare?.intro)
  list(report.compare?.notes).forEach((note, i) => add('compare.notes[' + i + ']', note))
  list(report.compare?.rows).forEach((row, i) => list(row?.cells).forEach((cell, j) => add('compare.rows[' + i + '].cells[' + j + ']', cell)))
  list(report.findings).forEach((finding, i) => {
    add('findings[' + i + '].short', finding?.short)
    add('findings[' + i + '].body', finding?.body)
  })
  list(report.contradictions).forEach((conflict, i) => {
    list(conflict?.claims).forEach((claim, j) => {
      add('contradictions[' + i + '].claims[' + j + '].text', claim?.text)
      add('contradictions[' + i + '].claims[' + j + '].attribution', claim?.attribution)
    })
    add('contradictions[' + i + '].resolution', conflict?.resolution)
  })
  list(report.openQuestions).forEach((open, i) => {
    add('openQuestions[' + i + '].question', open?.question)
    add('openQuestions[' + i + '].why', open?.why)
  })
  return fields
}

function list(value) {
  return Array.isArray(value) ? value : []
}

function checkSections(report, state) {
  const problems = []
  if (!stripTags(report.title)) problems.push(problem('missing-section', 'title', 'The report has no title.', 'Add a short noun-phrase title.'))
  if (!stripTags(report.answer?.bottomLine)) problems.push(problem('missing-section', 'answer.bottomLine', 'The answer has no bottom line.', 'Write 1-3 sentences answering the question, with [n] citations.'))
  for (const key of ['findings', 'contradictions', 'openQuestions']) {
    if (!Array.isArray(report[key])) problems.push(problem('missing-section', key, key + ' must be an array (empty when there is nothing to say).', 'Add "' + key + '": [].'))
  }

  const findingIds = new Set(list(report.findings).map((finding) => finding?.id))
  for (const subQuestion of state.sub_questions) {
    if (!findingIds.has(subQuestion.id)) problems.push(problem('missing-finding', 'findings', 'No finding for sub-question ' + subQuestion.id + ' ("' + subQuestion.question + '").', 'Add a finding with id "' + subQuestion.id + '".'))
  }
  const known = new Set(state.sub_questions.map((subQuestion) => subQuestion.id))
  const seen = new Set()
  list(report.findings).forEach((finding, i) => {
    if (seen.has(finding?.id)) problems.push(problem('duplicate-finding', 'findings[' + i + '].id', 'Finding id "' + finding?.id + '" appears twice.', 'Merge the two findings into one.'))
    seen.add(finding?.id)
    if (!known.has(finding?.id)) problems.push(problem('unknown-finding', 'findings[' + i + '].id', 'Finding id "' + finding?.id + '" is not a sub-question id.', 'Use one of: ' + [...known].join(', ') + '.'))
  })

  if (list(state.open_gaps).length > 0 && list(report.openQuestions).length === 0)
    problems.push(problem('missing-open-questions', 'openQuestions', 'The run left ' + state.open_gaps.length + ' gap(s) open, and the report lists no open question.', 'List every entry of open_gaps from synthesis-input.json under openQuestions.'))
  return problems
}

function checkCitations(report, context) {
  const problems = []
  for (const { path, html } of proseFields(report)) {
    for (const match of html.matchAll(CITATION_RE)) {
      const n = Number(match[1])
      if (!context.sources.has(n)) problems.push(problem('unresolved-citation', path, '[' + n + '] is not a source of this report.', 'Cite a source id from synthesis-input.json or remove the sentence.'))
      else if (!context.backed.has(n)) problems.push(problem('cites-unverified-source', path, '[' + n + '] has no verified claim behind it.', 'Remove the statement or move it to openQuestions without the citation.'))
      else if (DEAD_STATUSES.has(context.sources.get(n).status)) problems.push(problem('cites-dead-source', path, '[' + n + '] answered ' + context.sources.get(n).status + ' when it was fetched.', 'Cite another source for the statement or remove it.'))
    }
  }

  if (stripTags(report.answer?.bottomLine) && !CITATION_RE.test(report.answer.bottomLine) && context.verified.length > 0)
    problems.push(problem('uncited-answer', 'answer.bottomLine', 'The bottom line cites no source.', 'Add the [n] of the claims it rests on.'))
  CITATION_RE.lastIndex = 0

  const claimsBySubQuestion = new Set(context.verified.map((claim) => claim.sub_question))
  list(report.findings).forEach((finding, i) => {
    const text = (finding?.short ?? '') + (finding?.body ?? '')
    if (claimsBySubQuestion.has(finding?.id) && !/\[\d+\]/.test(text))
      problems.push(problem('uncited-finding', 'findings[' + i + ']', 'Finding ' + finding.id + ' has verified claims but cites none.', 'Cite the [n] of the claims it uses.'))
  })
  return problems
}

function checkKeyFigures(report, context) {
  return list(report.answer?.figures).flatMap((figure, i) => {
    const path = 'answer.figures[' + i + ']'
    const claim = context.verifiedClaim(figure?.claim)
    if (!claim) return [problem('unverified-figure', path, 'Key figure "' + figure?.label + '" names claim "' + figure?.claim + '", which is not a verified claim.', 'Point it at a verified claim id or drop the figure.')]
    if (!claimStates(claim, figure.value)) return [problem('figure-value-mismatch', path, 'Key figure value ' + figure.value + ' is not the number in claim ' + claim.id + ' ("' + claim.text + '").', 'Use the number the claim states.')]
    if (!shows(figure.display ?? String(figure.value), figure.value)) return [problem('figure-display-mismatch', path, 'Key figure shows "' + figure.display + '" for the value ' + figure.value + '.', 'Write "display" with the same number as "value".')]
    return []
  })
}

// A figure's value is a number, a date written YYYY-MM or YYYY-MM-DD, or a name the claim spells out, such as a version.
function claimStates(claim, value) {
  const wording = claim.text + ' ' + (claim.quote ?? '')
  const date = isoDate(value)
  if (date) return datesIn(wording).some((stated) => isSameDate(date, stated))
  if (!isNumeric(value)) return namesToken(wording, value)

  const number = Number(value)
  if (claim.value && Number.isFinite(claim.value.number)) return sameNumber(claim.value.number, number)
  return numbersIn(wording).some((stated) => sameNumber(stated, number))
}

// What the reader sees has to carry the value that was verified, whatever stands around it.
function shows(display, value) {
  const date = isoDate(value)
  if (date) return datesIn(String(display)).some((shown) => isSameDate(date, shown))
  if (!isNumeric(value)) return namesToken(String(display), value)
  return numbersIn(String(display)).some((shown) => sameNumber(shown, Number(value)))
}

function isNumeric(value) {
  return typeof value === 'number' ? Number.isFinite(value) : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
}

function isoDate(value) {
  const written = typeof value === 'string' ? value.trim().match(ISO_DATE_RE) : null
  return written ? { year: Number(written[1]), month: Number(written[2]), day: written[3] ? Number(written[3]) : null } : null
}

// "December 2026" states the month of 2026-12-08 but not the day, so a wanted day needs a stated day.
function isSameDate(wanted, stated) {
  return wanted.year === stated.year && wanted.month === stated.month && (wanted.day === null || wanted.day === stated.day)
}

function datesIn(text) {
  const dates = []
  const add = (year, month, day) => {
    if (month >= 1 && month <= 12) dates.push({ year: Number(year), month, day: day ? Number(day) : null })
  }
  for (const [, year, month, day] of text.matchAll(ISO_DATES_RE)) add(year, Number(month), day)
  for (const [, day, month, year] of text.matchAll(DAY_MONTH_YEAR_RE)) add(year, monthNumber(month), day)
  for (const [, month, day, year] of text.matchAll(MONTH_DAY_YEAR_RE)) add(year, monthNumber(month), day)
  for (const [, month, year] of text.matchAll(MONTH_YEAR_RE)) add(year, monthNumber(month), null)
  return dates
}

function monthNumber(name) {
  return MONTH_PREFIXES.findIndex((prefixes) => prefixes.includes(name.slice(0, MONTH_PREFIX_CHARS).toLowerCase())) + 1
}

// Whole tokens only: "3.15.3" is not stated by "3.15.30" or "13.15.3".
function namesToken(text, value) {
  const token = squash(value).toLowerCase()
  if (!token) return false
  const haystack = text.toLowerCase()
  const runsOnBefore = /^\d/.test(token) ? NUMBER_RUNS_ON_BEFORE_RE : WORD_RUNS_ON_BEFORE_RE
  for (let at = haystack.indexOf(token); at !== -1; at = haystack.indexOf(token, at + 1)) {
    const before = haystack.slice(0, at)
    const after = haystack.slice(at + token.length)
    if (!runsOnBefore.test(before) && !TOKEN_RUNS_ON_AFTER_RE.test(after)) return true
  }
  return false
}

function numbersIn(text) {
  return writtenNumbers(text).flatMap(readingsOf)
}

function writtenNumbers(text) {
  return text.match(/\d[\d\s\u00a0.,]*\d|\d/g) ?? []
}

// "1,5" is one and a half or fifteen hundred depending on the language, so each written number has both readings.
function readingsOf(written) {
  const compact = written.replace(/[\s\u00a0]/g, '')
  return [compact.replace(/,/g, ''), compact.replace(/\./g, '').replace(',', '.')].map(Number).filter(Number.isFinite)
}

function sameNumber(a, b) {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
}

function checkCompare(compare) {
  if (!compare) return []
  const problems = []
  const options = list(compare.options)
  if (options.length < 2) problems.push(problem('compare-shape', 'compare.options', 'A comparison needs at least two options.', 'List the options compared, or set "compare" to null.'))
  if (options.filter((option) => option?.recommended).length > 1) problems.push(problem('compare-shape', 'compare.options', 'More than one option is marked recommended.', 'Mark at most one.'))
  list(compare.rows).forEach((row, i) => {
    if (list(row?.cells).length !== options.length) problems.push(problem('compare-shape', 'compare.rows[' + i + ']', 'Row "' + row?.label + '" has ' + list(row?.cells).length + ' cells for ' + options.length + ' options.', 'Give one cell per option, in option order.'))
  })
  return problems
}

function checkMarkup(report) {
  const problems = []
  const markers = new Set()
  for (const { path, html } of proseFields(report)) {
    for (const removed of sanitizeProse(html).removed) {
      problems.push(problem('disallowed-html', path, removed + ' is not allowed in report prose.', 'Use only ' + ALLOWED_TAGS.join(', ') + '; a link is <a href="https://...">, and no tag takes style or event attributes.'))
    }
    const placed = [...html.matchAll(FIGURE_MARKER_RE)].map((match) => match[1])
    if (isFindingBody(path)) placed.forEach((id) => markers.add(id))
    else if (placed.length) problems.push(problem('figure-outside-finding', path, 'Only a finding body draws a figure; this text holds {{figure:' + placed.join('}}, {{figure:') + '}}.', 'Move the marker into a finding body, on its own.'))
    if (MISWRITTEN_MARKER_RE.test(html.replace(FIGURE_MARKER_RE, ''))) problems.push(problem('miswritten-figure-marker', path, 'The text holds a figure marker not written as {{figure:id}}.', 'Write the marker as {{figure:<id>}} with the id of its spec, or remove it.'))
  }

  const specIds = new Set(list(report.figureSpecs).map((spec) => spec?.id))
  for (const id of markers) if (!specIds.has(id)) problems.push(problem('figure-without-spec', 'figureSpecs', '{{figure:' + id + '}} has no figure spec.', 'Add the spec or remove the marker.'))
  for (const id of specIds) if (!markers.has(id)) problems.push(problem('figure-without-marker', 'figureSpecs', 'Figure spec "' + id + '" is placed nowhere.', 'Put {{figure:' + id + '}} on its own in a finding body, or drop the spec.'))
  return problems
}

// The renderer refuses a page where one claim carries two values, so the repair pass has to hear about it first.
function checkClaimData(report, context) {
  const problems = []
  for (const { path, html } of proseFields(report)) {
    const wrapped = (html.match(/<data\b/g) ?? []).length
    if (wrapped !== [...html.matchAll(CLAIM_DATA_RE)].length) problems.push(problem('disallowed-html', path, 'A <data> tag is not written as <data value="..." data-claim="...">.', 'Write value first, then data-claim, both in double quotes, and nothing else.'))
    for (const [, value, id, shown] of html.matchAll(CLAIM_DATA_RE)) {
      const claim = context.verifiedClaim(id)
      if (!claim) problems.push(problem('unverified-figure', path, '<data> names claim "' + id + '", which is not a verified claim.', 'Use a verified claim id or drop the <data> wrapper.'))
      else if (!claimStates(claim, value)) problems.push(problem('figure-value-mismatch', path, '<data value="' + value + '"> is not the number in claim ' + claim.id + '.', 'Use the number the claim states.'))
      else if (!shows(shown, value)) problems.push(problem('figure-display-mismatch', path, '<data value="' + value + '"> shows "' + shown + '".', 'Write the same number inside the tag as in "value".'))
    }
  }
  return problems
}

// The renderer refuses a page where one claim carries two values, whichever of them the claim states.
function checkClaimValuesAgree(report) {
  const stated = new Map()
  const add = (claim, value) => claim && stated.set(claim, (stated.get(claim) ?? new Set()).add(isNumeric(value) ? String(Number(value)) : String(value)))
  for (const figure of list(report.answer?.figures)) add(figure?.claim, figure?.value)
  for (const { html } of proseFields(report)) for (const [, value, claim] of html.matchAll(CLAIM_DATA_RE)) add(claim, value)

  return [...stated].filter(([, values]) => values.size > 1).map(([claim, values]) =>
    problem('claim-value-conflict', 'report', 'Claim ' + claim + ' is stated with different values: ' + [...values].join(', ') + '.', 'Write the one value the claim states in every key figure and <data> tag that names it.'),
  )
}

function checkFigureSpecs(report, context) {
  return list(report.figureSpecs).flatMap((spec, i) => specProblems(spec ?? {}, context).map(([code, message, fix]) => problem(code, 'figureSpecs[' + i + ']', message, fix)))
}

// Shape, caps and layout are the figure generator's own rules, asked from the generator so the repair pass hears what
// the renderer would refuse, apart from text that is only too wide; which claim and source a number may come from is checked here.
function specProblems(spec, context) {
  const found = []
  const add = (code, message, fix) => found.push([code, message, fix])

  const shapeErrors = validateFigure(spec).errors.filter((error) => !error.code.startsWith('source/') && !isLabelOverflow(error))
  // The generator reports some fields once per rule that reads them.
  const said = new Map(shapeErrors.map((error) => [(error.path ? error.path + ': ' : '') + error.message + '.', error.hint]))
  for (const [message, hint] of said) add('figure-shape', message, hint)

  const declared = new Set(specDeclaredSources(spec))
  for (const n of declared) if (!context.backed.has(n)) add('figure-source', 'Figure source ' + n + ' is not a source with a verified claim.', 'Use source ids from synthesis-input.json.')

  const shape = FIGURE_KINDS[spec.kind]
  if (shape === 'chart') list(spec.data).forEach((datum) => datumProblems(datum ?? {}, datum?.label, declared, context, add))
  if (shape === 'table') list(spec.rows).forEach((row) => list(row?.cells).forEach((cell) => datumProblems(cell ?? {}, row?.label, declared, context, add)))
  return found
}

function datumProblems(datum, label, declared, context, add) {
  const claim = context.verifiedClaim(datum.claim_id)
  if (!claim) add('unverified-figure', 'Figure value "' + label + '" names claim "' + datum.claim_id + '", which is not a verified claim.', 'Use a verified claim id or drop the value.')
  else if (!statesEvery(claim, datum.value)) add('figure-value-mismatch', 'Figure value ' + datum.value + ' for "' + label + '" is not the number in claim ' + claim.id + '.', 'Use the number the claim states.')

  const cited = list(datum.source_ids).map(sourceNumber)
  const undeclared = cited.filter((n) => !declared.has(n))
  for (const n of undeclared) add('figure-source', 'Value "' + label + '" cites source ' + n + ', missing from the figure\'s source_ids.', 'Add it to the spec\'s source_ids.')
  if (claim && undeclared.length === 0 && !cited.includes(claim.source)) add('figure-source', 'Value "' + label + '" comes from claim ' + claim.id + ' of source ' + claim.source + ' but cites ' + (cited.join(', ') || 'nothing') + '.', 'Cite "S' + claim.source + '" on the value.')
}

// A table cell may hold text; every number in it still has to be the claim's, as a number or as the claim writes it
// (a version such as "3.15.3" has no reading as a number).
function statesEvery(claim, value) {
  if (typeof value === 'number') return claimStates(claim, value)
  return writtenNumbers(String(value ?? '')).every((written) => readingsOf(written).some((stated) => claimStates(claim, stated)) || claimStates(claim, written.trim()))
}

function specDeclaredSources(spec) {
  return list(spec.source_ids).map(sourceNumber).filter(Number.isFinite)
}

function specSourceIds(spec) {
  const nested = [...list(spec?.data), ...list(spec?.nodes), ...list(spec?.rows).flatMap((row) => list(row?.cells))].flatMap((item) => list(item?.source_ids))
  return [...list(spec?.source_ids), ...nested].map(sourceNumber).filter(Number.isFinite)
}

// Figure specs write a source as "S3"; prose writes it as [3]. Both are source 3.
function sourceNumber(id) {
  return Number(String(id).replace(/^s/i, ''))
}

// An extended report only adds: every earlier finding is still there and still says what it said.
function checkAppendOnly(report, priorReport) {
  if (!priorReport) return []
  const current = new Map(list(report.findings).map((finding) => [finding?.id, finding]))

  return list(priorReport.findings).flatMap((earlier) => {
    const kept = current.get(earlier?.id)
    if (!kept) return [problem('dropped-prior-finding', 'findings', 'The earlier report\'s finding "' + earlier.id + '" is gone.', 'Restore it: an extended report only adds.')]
    if (!proseOf(kept.body).includes(proseOf(earlier.body))) return [problem('changed-prior-finding', 'findings', 'The body of the earlier finding "' + earlier.id + '" was rewritten.', 'Restore its earlier text from snapshots/ and add the new material after it.')]
    return []
  })
}

// A figure may be left out of an earlier finding when it no longer passes its check, so markers are not held to it.
function proseOf(body) {
  return squash(stripTags(String(body ?? '').replace(PLACED_FIGURE_RE, '')))
}

// evals/grade.mjs reads Markdown, so its truncation and number-consistency checks run on a projection of the report.
function checkProjection(report) {
  const { truncation } = gradeReport(toMarkdown(report), { kind: 'markdown' })
  return [
    ...truncation.reasons.map((reason) => problem('truncated', 'report', 'The report looks cut off (' + reason + ').', 'Finish the last section.')),
    ...numericMismatches(report).map((mismatch) =>
      problem('numeric-mismatch', 'answer', 'The answer says "' + mismatch.answer + '" where the table row "' + mismatch.rows.join(', ') + '" says ' + mismatch.table.join(', ') + '.', 'Make the answer and the table state the same number; the verified claim decides which.'),
    ),
  ]
}

// The answer and the table must agree on a number both take from a claim. A computed total is no such number: it
// stands beside the rates it was computed from, and a rate is not a wrong total. Nor is a monthly price a wrong
// yearly one.
function numericMismatches(report) {
  const mismatchesIn = (projected) => gradeReport(toMarkdown(projected), { kind: 'markdown' }).numericConsistency.mismatches
  // A sentence with a computed value can also hold the claimed number the answer repeats, so a number missing from
  // the table without the computed text counts only when the whole table lacks it too.
  const inWholeReport = new Set(mismatchesIn(report).map(mismatchKey))
  return mismatchesIn(withoutComputed(report))
    .filter((mismatch) => inWholeReport.has(mismatchKey(mismatch)))
    .map((mismatch) => ({ ...mismatch, table: mismatch.table.filter((value) => samePeriod(value, mismatch.answer)) }))
    .filter((mismatch) => mismatch.table.length > 0)
}

function mismatchKey(mismatch) {
  return mismatch.answer + '\n' + mismatch.sentence
}

function withoutComputed(report) {
  const answer = report.answer ?? {}
  const compare = report.compare && {
    ...report.compare,
    rows: list(report.compare.rows).filter((row) => !COMPUTED_RE.test(row?.label ?? '')).map((row) => ({ ...row, cells: list(row?.cells).map(dropComputed) })),
  }
  return { ...report, answer: { ...answer, bottomLine: dropComputed(answer.bottomLine), points: list(answer.points).map(dropComputed) }, compare }
}

function dropComputed(prose) {
  return stripTags(prose).split(SENTENCE_END_RE).filter((sentence) => !COMPUTED_RE.test(sentence)).join(' ')
}

function samePeriod(a, b) {
  return !periodOf(a) || !periodOf(b) || periodOf(a) === periodOf(b)
}

function periodOf(quantity) {
  const per = quantity.match(RATE_RE)?.[1].toLowerCase() ?? ''
  return PERIODS.find(([, pattern]) => pattern.test(per))?.[0] ?? ''
}

export function toMarkdown(report) {
  const text = (html) => stripTags(html)
  const bullets = (items) => (items.length ? items.map((item) => '- ' + item) : ['None.'])
  const lines = ['# ' + text(report.title), '', '## Answer', text(report.answer?.bottomLine)]
  lines.push(...list(report.answer?.figures).map((figure) => '- ' + text(figure?.label) + ': ' + text(figure?.display)))
  lines.push(...list(report.answer?.points).map((point) => '- ' + text(point)))

  if (report.compare) {
    const options = list(report.compare.options)
    lines.push('', '## Comparison', '', tableRow([report.compare.criteriaLabel ?? '', ...options.map((option) => option?.name ?? '')]), tableRow(['---', ...options.map(() => '---')]))
    lines.push(...list(report.compare.rows).map((row) => tableRow([row?.label ?? '', ...list(row?.cells).map(text)])), '')
  }
  for (const spec of list(report.figureSpecs).filter((candidate) => candidate?.kind === 'compare-table')) {
    lines.push('', tableRow(['', ...list(spec.columns)]), tableRow(['---', ...list(spec.columns).map(() => '---')]))
    lines.push(...list(spec.rows).map((row) => tableRow([row?.label ?? '', ...list(row?.cells).map((cell) => String(cell?.value ?? '') + (cell?.unit ? ' ' + cell.unit : ''))])), '')
  }

  lines.push('', '## Findings')
  for (const finding of list(report.findings)) lines.push('', text(finding?.question), '', text(finding?.short), '', text(finding?.body))
  lines.push('', '## Contradictions', ...bullets(list(report.contradictions).map((conflict) => text(conflict?.topic) + ': ' + text(conflict?.resolution))))
  lines.push('', '## Open questions', ...bullets(list(report.openQuestions).map((open) => text(open?.question))))
  lines.push('', '## Follow-ups', ...bullets(list(report.followUps).map((followUp) => text(followUp?.question))))
  lines.push('', '## Sources', ...list(report.sources).map((source) => '[' + source.n + '] ' + text(source.title) + ' ' + source.url))
  lines.push('', '## Confidence and method', 'Size: ' + (report.method?.size ?? 'unknown') + '.')
  return lines.join('\n')
}

function tableRow(cells) {
  return '| ' + cells.map((cell) => String(cell).replace(/\|/g, '/')).join(' | ') + ' |'
}

function latestSnapshot(outDir) {
  const dir = join(outDir, 'snapshots')
  if (!existsSync(dir)) return null
  const runs = readdirSync(dir).map((name) => name.match(/^report-run(\d+)\.json$/)).filter(Boolean).sort((a, b) => Number(b[1]) - Number(a[1]))
  return runs.length ? JSON.parse(readFileSync(join(dir, runs[0][0]), 'utf8')) : null
}

function main() {
  const [outDir, ...flags] = process.argv.slice(2)
  if (!outDir) throw new Error('usage: node check-report.mjs <outDir> [--sync] [--codes] [--recover] [--syntax]')
  const has = (flag) => flags.includes(flag)

  const read = readReport(outDir, has('--recover'))
  const checked = read.report ? checkParsed(outDir, read, { sync: has('--sync'), syntaxOnly: has('--syntax'), omitFigures: has('--sync') && has('--recover') }) : { ok: false, problems: read.syntaxProblems, warnings: [] }
  // The repair agent has no shell: it reads the problems, with their messages and fixes, from this file.
  mkdirSync(join(outDir, 'checks'), { recursive: true })
  writeFileSync(join(outDir, 'checks', 'report.json'), JSON.stringify(checked, null, 2) + '\n')
  return has('--codes') ? codesOnly(checked) : checked
}

// "report" is null when no reading of the file parses. Without "recover" a report that code could recover is still
// read, in memory only, so the one repair pass gets the problems of its content beside the places that do not parse.
function readReport(outDir, recover) {
  const reportPath = join(outDir, 'report.json')
  if (!existsSync(reportPath)) return { report: null, syntaxProblems: [problem('invalid-json', 'report.json', 'report.json is missing.', 'Write the file as one complete JSON object.')] }

  const text = readFileSync(reportPath, 'utf8')
  const parsed = parseReport(text)
  if (parsed.report) return { report: parsed.report, syntaxProblems: [], recovered: null }

  const recovered = recoverReport(text)
  const syntaxProblems = parsed.defects.map(syntaxProblem)
  if (!recovered || !recover) return { report: recovered ? recovered.report : null, syntaxProblems, recovered: null }

  copyFileSync(reportPath, join(outDir, INVALID_REPORT_COPY))
  writeFileSync(reportPath, recovered.text)
  return { report: recovered.report, syntaxProblems: [], recovered }
}

function syntaxProblem({ message, line, column, excerpt }) {
  const place = 'report.json:' + line + ':' + column
  return { ...problem('invalid-json', place, 'report.json is not valid JSON at line ' + line + ', column ' + column + ': ' + message + ' Text around it: ' + excerpt, SYNTAX_FIX), line, column, excerpt }
}

function checkParsed(outDir, { report, syntaxProblems, recovered }, { sync, syntaxOnly, omitFigures }) {
  if (syntaxOnly) return { ok: syntaxProblems.length === 0, problems: syntaxProblems, warnings: [] }

  const state = JSON.parse(readFileSync(join(outDir, 'state.json'), 'utf8'))
  const priorReport = latestSnapshot(outDir)
  const check = (candidate) => {
    const synced = sync ? syncFromState(candidate, state) : candidate
    return { synced, found: checkReport(synced, state, { priorReport }) }
  }
  const first = check(report)
  if (syntaxProblems.length) return { ok: false, problems: [...syntaxProblems, ...first.found.problems], warnings: first.found.warnings }

  const omitted = omitFigures ? brokenFigures(first.synced, first.found.problems) : []
  const { synced, found } = omitted.length ? check(withoutFigures(first.synced, omitted)) : first
  const warnings = [...found.warnings, ...omitted.map(omissionWarning), ...(recovered ? [recoveryWarning(recovered)] : [])]
  if (sync) writeFileSync(join(outDir, 'report.json'), JSON.stringify(withInconsistencyNote(synced, warnings), null, 2) + '\n')
  return { ...found, warnings }
}

// A figure is an extra to the prose: one the repair pass left wrong costs the reader that picture, never the report.
function brokenFigures(report, problems) {
  const specs = list(report.figureSpecs)
  const reasons = new Map()
  const add = (id, reason) => reasons.set(id, [...(reasons.get(id) ?? []), reason])

  for (const { path, message } of problems) {
    const index = path.match(SPEC_PATH_RE)?.[1]
    if (index !== undefined) add(specs[index]?.id, message)
  }
  const specIds = new Set(specs.map((spec) => spec?.id))
  const placed = markedFigures(proseFields(report).filter(({ path }) => isFindingBody(path)), FIGURE_MARKER_RE)
  for (const id of specIds) if (!placed.has(id)) add(id, 'It is placed nowhere in the report.')
  for (const id of markedFigures(proseFields(report), PLACED_FIGURE_RE)) if (!specIds.has(id)) add(id, 'The report holds no spec for it.')

  return [...reasons].map(([id, said]) => ({ id, reason: said.join(' ') }))
}

function markedFigures(fields, markerRe) {
  return new Set(fields.flatMap(({ html }) => [...html.matchAll(markerRe)].map((match) => match[1])))
}

function isFindingBody(path) {
  return FINDING_BODY_PATH_RE.test(path)
}

function withoutFigures(report, omitted) {
  const gone = new Set(omitted.map(({ id }) => id))
  const { figureSpecs, ...rest } = report
  const unplaced = mapStrings(rest, (text) => text.replace(PLACED_FIGURE_RE, (marker, id) => (gone.has(id) ? '' : marker)))
  const notes = omitted.map(({ id, reason }) => OMITTED_FIGURE_NOTE + ' (' + id + '): ' + reason)
  return { ...unplaced, figureSpecs: list(figureSpecs).filter((spec) => !gone.has(spec?.id)), method: { ...unplaced.method, notes: [...list(unplaced.method?.notes), ...notes] } }
}

function mapStrings(value, change) {
  if (typeof value === 'string') return change(value)
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, change))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStrings(item, change)]))
  return value
}

function omissionWarning({ id, reason }) {
  return problem('figure-omitted', 'figureSpecs', 'Figure "' + id + '" was left out of the report. ' + reason, 'To bring it back, correct its spec and put {{figure:' + id + '}} on its own in a finding body.')
}

function recoveryWarning({ defects }) {
  const places = defects.map(({ line, column }) => line + ':' + column).join(', ')
  return { code: 'json-recovered', path: 'report.json', message: 'report.json was not valid JSON; code escaped ' + defects.length + ' character(s) inside its strings (line:column ' + places + '). The file as written is kept in ' + INVALID_REPORT_COPY + '.', fix: 'Read the text at these places and compare it with ' + INVALID_REPORT_COPY + ' when a sentence or a list entry ends in the wrong place.' }
}

// The method block is rebuilt from the state on every sync, so the note always describes the report as it stands.
function withInconsistencyNote(report, warnings) {
  const flagged = warnings.filter(isHeuristic)
  if (!flagged.length) return report
  const note = INCONSISTENCY_NOTE + flagged.map((found) => found.path + ': ' + found.message).join(' ')
  return { ...report, method: { ...report.method, notes: [...list(report.method?.notes), note] } }
}

// Messages quote the report and its claims, which is text from the web: a caller that holds a shell gets none of it.
function codesOnly({ ok, problems, warnings }) {
  const codeAndPath = ({ code, path }) => ({ code, path })
  return { ok, problems: problems.map(codeAndPath), warnings: warnings.filter((found) => found.fix).map(codeAndPath) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(JSON.stringify(main(), null, 2) + '\n')
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exit(2)
  }
}
