export const state = (overrides = {}) => ({
  question: 'What do GitHub-hosted runners cost?',
  lang: 'en',
  today: '2026-12-21',
  sub_questions: [{ id: 'q1', question: 'What is the per-minute price?' }, { id: 'q2', question: 'What changed recently?' }],
  sources: [
    { n: 1, page_id: 'pa', url: 'https://docs.github.com/en/billing/pricing', title: 'Actions runner pricing', tier: 'primary', accessed: '2026-12-21' },
    { n: 2, page_id: 'pb', url: 'https://github.blog/changelog/pricing', title: 'Changelog', tier: 'primary', accessed: '2026-12-21' },
    { n: 3, page_id: 'pc', url: 'https://forum.example.com/t/1', title: 'Forum thread', tier: 'community', accessed: '2026-12-21' },
  ],
  claims: [
    { id: 'C1', sub_question: 'q1', source: 1, status: 'verified', text: 'Linux 2-core runners cost $0.006 per minute', quote: 'Linux 2-core $0.006', value: { number: 0.006, unit: 'USD/min' } },
    { id: 'C2', sub_question: 'q1', source: 1, status: 'verified', text: 'Windows 2-core runners cost $0.010 per minute', quote: 'Windows 2-core $0.010' },
    { id: 'C3', sub_question: 'q2', source: 2, status: 'verified', text: 'Prices dropped on 1 January 2026', quote: 'Effective January 1, 2026' },
    { id: 'C4', sub_question: 'q2', source: 3, status: 'refuted', text: 'Prices will double in 2027', quote: 'will double' },
  ],
  open_gaps: [],
  followups: [{ question: 'What do larger runners cost?', why: 'Not covered.' }, { question: 'What do ARM runners cost?', why: 'Not covered.' }, { question: 'How is storage billed?', why: 'Adjacent.' }],
  method: { size: 'small', rounds: 1, claims: { total: 4, verified: 3 }, verified_pct: 75, panel: { mode: 'panel', calls: 6, agreement_pct: 83 }, models: { synth: { model: 'opus', effort: 'high' } }, tokens: { output: 41000 }, notes: [] },
  ...overrides,
})

export const report = (overrides = {}) => ({
  title: 'GitHub-hosted runner prices',
  searchSummary: 'Per-minute prices of GitHub-hosted runners.',
  answer: {
    bottomLine: 'A Linux 2-core runner costs $0.006 per minute [1].',
    figures: [{ label: 'Linux 2-core', value: 0.006, display: '$0.006/min', claim: 'C1', note: 'Per minute [1].' }],
    points: ['Windows costs $0.010 per minute [1].'],
  },
  compare: null,
  findings: [
    { id: 'q1', question: 'What is the per-minute price?', short: 'Linux is the cheapest [1].', body: '<p>Linux 2-core runners cost $0.006 per minute, Windows $0.010 [1].</p>' },
    { id: 'q2', question: 'What changed recently?', short: 'Prices dropped in January 2026 [2].', body: '<p>The new prices took effect on 1 January 2026 [2].</p>' },
  ],
  contradictions: [],
  openQuestions: [],
  figureSpecs: [],
  ...overrides,
})
