import { findingHash, fnv1a } from '../../scripts/lib/text.mjs'
import { pagesOf } from '../../scripts/check-findings.mjs'
import { assembleDecisions, headFingerprint } from '../../scripts/state.mjs'

export const WORKFLOW = 'deep-research.js'
export const BASE_ARGS = { question: 'What do GitHub-hosted runners cost?', outDir: '/research/runners', pluginRoot: '/plugin', today: '2026-12-21' }

export const finding = (subQuestion, claim, extra = {}) => ({ sub_question: subQuestion, claim, quote: 'The page says: ' + claim, ...extra })
export const source = (pageId, findings, extra = {}) => ({ page_id: pageId, url: 'https://example.com/' + pageId, title: 'Page ' + pageId, trust_tier: 'primary', findings, ...extra })
export const subQuestion = (n) => ({ question: 'Sub-question ' + n + '?', closed_when: 'Fact ' + n + ' is stated.', query: 'query ' + n, recency_query: 'recent ' + n })

export const accepted = (call) => ({ verdict: 'agree', decision: 'accepted', claim_id: call.claim_id })
export const rejected = (call) => ({ verdict: 'agree', decision: 'rejected', claim_id: call.claim_id })
export const undecided = (call) => ({ verdict: 'disagree', decision: 'undecided', claim_id: call.claim_id })
export const noPanel = () => ({ verdict: 'none', decision: 'undecided', error: 'no backend has a key' })

export const judgeCall = (prompt) => JSON.parse(prompt.slice(prompt.indexOf('{"kind"')))
// A courier that carries several calls gets one argument object per line.
export const judgeCalls = (prompt) => prompt.split('\n').filter((line) => line.startsWith('{"kind"')).map((line) => JSON.parse(line))

export const headOf = (fields) => {
  const head = { ok: true, question: 'Original question?', lang: 'en', size: 'small', runs: 1, sub_questions: [], open_gaps: [], ...fields }
  return { ...head, fingerprint: headFingerprint(head) }
}

// A scripted run: every agent the workflow can start has a default reply that lets the run pass, and a test replaces
// only the replies its behaviour depends on.
export class Scenario {
  plan = { sub_questions: [subQuestion(1), subQuestion(2)] }
  // By retriever file stem ("r1-01"). A stem with no entry found nothing.
  retrievals = {}
  // What the retrievers left in their files, when it differs from what they returned.
  disk = null
  // What the script runner returns for the page check-findings.mjs printed: a test replaces it to play a lossy relay.
  relay = (printed) => printed
  spans = {}
  links = {}
  hashes = {}
  duplicates = {}
  judge = { size: (call) => ({ verdict: 'agree', decision: 'choice', choice: 'small', claim_id: call.claim_id }), support: accepted, coverage: accepted, completeness: accepted, consistency: accepted }
  // What a courier with several panel calls returns for the tool's answers: a test replaces it to play a lost answer.
  courier = (results) => ({ results })
  refuter = () => ({ refuted: false, reason: 'The page states it.' })
  coverage = (prompt) => ({ sub_questions: [...new Set([...prompt.matchAll(/^\[(q\d+)\]/gm)].map((match) => match[1]))].map((id) => ({ id, closed: true })), completeness: 3 })
  conflicts = { conflicts: [] }
  followups = { followups: [1, 2, 3].map((n) => ({ question: 'Follow-up ' + n + '?', why: 'Because ' + n + '.' })) }
  head = null
  // What the file-writer leaves on disk for the JSON it was given: a test replaces it to play a copying slip.
  scribe = (json) => json
  files = new Map()
  persist = (payload) => ({ ok: true, fingerprint: fnv1a(payload), sources: 0, claims: 0, verified: 0 })
  synth = { written: true, title: 'Runner prices', summary: 'Linux runners cost $0.006 per minute.' }
  // What check-report.mjs --syntax prints after each attempt of the writer.
  syntaxChecks = [{ ok: true, problems: [], warnings: [] }]
  reportChecks = [{ ok: true, problems: [], warnings: [] }]
  repair = { fixed: true }
  decisions = null
  payload = null

  rules() {
    return [
      [/^state:head/, () => this.head && (this.head.ok ? { ok: true, fingerprint: this.head.fingerprint } : this.head)],
      [/^head:read/, () => this.head],
      [/^plan$/, () => this.plan],
      [/^retrieve:/, (prompt, opts) => this.retrievals[opts.label.slice('retrieve:'.length)] ?? { sources: [], fetches: 1 }],
      [/^check:r\d+/, (prompt, opts, n) => {
        const [, round, page] = prompt.match(/ --round (\d+) --page (\d+)\n/)
        return this.relay(pagesOf(this.#codeCheck(Number(round)))[Number(page) - 1], opts.label, n)
      }],
      [/^judge:/, (prompt, opts) => {
        // The tool echoes the kind of every call it answered; a reply may override it to play a courier's mistake.
        const answer = (call) => ({ kind: call.kind, ...this.judge[call.kind](call) })
        return opts.schema.required.includes('results') ? this.courier(judgeCalls(prompt).map(answer), opts.label) : answer(judgeCall(prompt))
      }],
      [/^refute:/, (prompt, opts) => this.refuter(opts.label)],
      [/^coverage:/, (prompt) => this.coverage(prompt)],
      [/^conflicts:/, () => this.conflicts],
      [/^followups/, (prompt, opts, n) => (typeof this.followups === 'function' ? this.followups(n) : this.followups)],
      [/^state:write/, (prompt) => {
        const file = prompt.match(/between the markers to (\S+),/)[1]
        this.files.set(file, this.scribe(prompt.slice(prompt.indexOf('<<<JSON\n') + 8, prompt.lastIndexOf('\nJSON>>>')), file))
        return { written: true }
      }],
      [/^state:build/, (prompt, opts, n) => this.#build(prompt, n)],
      [/^synthesize/, () => this.synth],
      [/^syntax:report/, (prompt, opts, n) => this.syntaxChecks[Math.min(n, this.syntaxChecks.length - 1)]],
      [/^check:report/, (prompt, opts, n) => this.reportChecks[Math.min(n, this.reportChecks.length - 1)]],
      [/^repair$/, () => this.repair],
    ]
  }

  // What state.mjs would print for the parts on disk; "persist" plays the build once they are complete.
  #build(prompt, n) {
    const [, partsDir, fingerprints] = prompt.match(/ build '[^']+' '([^']+)' --parts (\S+) --expect /)
    const texts = [...this.files].filter(([file]) => file.startsWith(partsDir + '/')).map(([, text]) => text)
    const { decisions, missing } = assembleDecisions(texts, fingerprints.split(','))
    if (missing.length) return { ok: false, missing }

    this.decisions = decisions
    this.payload = JSON.stringify(decisions)
    return this.persist(this.payload, n)
  }

  // What check-findings.mjs would print for the round's retrieval files, with the real hash function.
  #codeCheck(round) {
    const files = this.disk ?? this.retrievals
    const stems = Object.keys(files).filter((stem) => stem.startsWith('r' + round + '-')).sort()
    const sources = []
    const findings = []
    for (const stem of stems) {
      files[stem].sources.forEach((listed, sourceIndex) => {
        const sourceKey = stem + '/' + sourceIndex
        sources.push({ key: sourceKey, page_id: listed.page_id, link: this.links[sourceKey] ?? 'ok' })
        listed.findings.forEach((found, findingIndex) => {
          const key = sourceKey + '/' + findingIndex
          findings.push({ key, span: this.spans[key] ?? 'page', hash: this.hashes[key] ?? findingHash(found, listed.page_id), ...(this.duplicates[key] ? { duplicate_of: this.duplicates[key] } : {}) })
        })
      })
    }
    return { round, sources, findings }
  }
}
