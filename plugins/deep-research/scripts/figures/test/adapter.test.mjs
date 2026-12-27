import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderWithSkill } from '../index.mjs'
import { flowSpec, hbarSpec, idsIn, referencesIn } from './helpers.mjs'

const SKILL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 80"><defs><marker id="arrowhead"><path d="M0 0"/></marker></defs><style>.node{fill:#eee}</style><rect class="node" width="90" height="40"/><line x1="90" x2="130" y1="20" y2="20" marker-end="url(#arrowhead)"/></svg>'

const spyRunner = (...answers) => {
  const calls = []
  const runner = async (request) => {
    calls.push(request)
    const answer = answers[Math.min(calls.length, answers.length) - 1]
    if (answer instanceof Error) throw answer
    return answer
  }
  return Object.assign(runner, { calls })
}

test('a flow is drawn by the chosen skill, sanitized, namespaced and given accessible names', async () => {
  const runner = spyRunner(SKILL_SVG)

  const result = await renderWithSkill(flowSpec(), { skill: 'archify', runner })

  assert.equal(result.via, 'skill')
  assert.equal(result.fallback, null)
  assert.match(result.html, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" id="fig-pipeline"/)
  assert.match(result.html, /<style>#fig-pipeline \.node\{fill:#eee\}<\/style>/)
  assert.match(result.html, /marker-end="url\(#fig-pipeline-arrowhead\)"/)
  assert.match(result.html, /<title id="fig-pipeline--title">The research pipeline<\/title>/)
  assert.equal(runner.calls.length, 1)
  assert.deepEqual(runner.calls[0].repair, null)
  assert.equal(runner.calls[0].skill, 'archify')
})

test('charts and tables never go to the skill', async () => {
  const runner = spyRunner(SKILL_SVG)

  const result = await renderWithSkill(hbarSpec(), { skill: 'archify', runner })

  assert.equal(result.via, 'ootb')
  assert.equal(result.fallback, null)
  assert.equal(runner.calls.length, 0)
  assert.match(result.html, /dr-chart--hbar/)
})

test('without a chosen skill a flow is drawn by the generator', async () => {
  const result = await renderWithSkill(flowSpec(), {})

  assert.equal(result.via, 'ootb')
  assert.match(result.html, /dr-chart--flow/)
})

test('output that fails the sanitizer is retried once with the repair hint, then the generator draws the flow', async () => {
  const runner = spyRunner('<html><body>' + SKILL_SVG + '</body></html>')

  const result = await renderWithSkill(flowSpec(), { skill: 'archify', runner })

  assert.equal(result.via, 'ootb')
  assert.equal(result.fallback.code, 'svg/not-single-root')
  assert.equal(result.fallback.skill, 'archify')
  assert.match(result.html, /dr-chart--flow/)
  assert.equal(runner.calls.length, 2)
  assert.equal(runner.calls[1].repair.code, 'svg/not-single-root')
  assert.match(runner.calls[1].repair.hint, /single <svg>/)
})

test('a retry that succeeds is used and nothing is recorded as a fallback', async () => {
  const runner = spyRunner(new Error('boom'), SKILL_SVG)

  const result = await renderWithSkill(flowSpec(), { skill: 'archify', runner })

  assert.equal(result.via, 'skill')
  assert.equal(result.fallback, null)
  assert.equal(runner.calls.length, 2)
  assert.equal(runner.calls[1].repair.code, 'skill/runner-failed')
})

test('the recorded fallback code is the first failure, not the last', async () => {
  const runner = spyRunner(new Error('not installed'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>')

  const result = await renderWithSkill(flowSpec(), { skill: 'archify', runner })

  assert.equal(result.via, 'ootb')
  assert.equal(result.fallback.code, 'skill/runner-failed')
})

test('an SVG with no viewBox cannot scale and falls back', async () => {
  const runner = spyRunner('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="5" height="5"/></svg>')

  const result = await renderWithSkill(flowSpec(), { skill: 'archify', runner })

  assert.equal(result.fallback.code, 'svg/no-viewbox')
})

test('a runner that returns no text falls back', async () => {
  const result = await renderWithSkill(flowSpec(), { skill: 'archify', runner: spyRunner(undefined) })

  assert.equal(result.fallback.code, 'skill/not-svg')
})

test('a runner that never answers is cut off at the timeout and the generator draws the flow', async () => {
  const runner = () => new Promise(() => {})

  const result = await renderWithSkill(flowSpec(), { skill: 'archify', runner, timeoutMs: 20 })

  assert.equal(result.fallback.code, 'skill/timeout')
  assert.match(result.html, /dr-chart--flow/)
})

test('hostile skill output is cleaned before it is inlined', async () => {
  const runner = spyRunner('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="x()"><script>alert(1)</script><rect width="5" height="5"/></svg>')

  const { html } = await renderWithSkill(flowSpec(), { skill: 'archify', runner })

  assert.doesNotMatch(html, /script|onload|alert/)
})

test('a skill figure and a generator figure inlined together share no id', async () => {
  const skill = await renderWithSkill(flowSpec(), { skill: 'archify', runner: spyRunner(SKILL_SVG) })
  const own = await renderWithSkill(hbarSpec(), {})
  const ids = idsIn(skill.html + own.html)

  assert.equal(new Set(ids).size, ids.length)
  for (const reference of referencesIn(skill.html + own.html)) assert.ok(ids.includes(reference), reference)
})

test('a flow whose word is too wide for the generator is still drawn by the skill', async () => {
  const runner = spyRunner(SKILL_SVG)
  const spec = flowSpec({ nodes: flowSpec().nodes.map((node, index) => index === 0 ? { ...node, label: 'Supercalifragilisticexpialidociousness' } : node) })

  const result = await renderWithSkill(spec, { skill: 'archify', runner })

  assert.equal(result.via, 'skill')
})

test('an invalid spec is refused before the skill is called', async () => {
  const runner = spyRunner(SKILL_SVG)

  await assert.rejects(renderWithSkill(flowSpec({ edges: [{ from: 'plan', to: 'write' }] }), { skill: 'archify', runner }), { code: 'spec/invalid' })
  assert.equal(runner.calls.length, 0)
})
