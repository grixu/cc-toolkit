const SKILL = 'test-writing:test-writing'
const SKILL_NAMES = [SKILL, 'test-writing']
const MAIN_LOOP = 'main'

const TEST_FILE = /(\.(test|spec|cy)\.[cm]?[jt]sx?$)|(\/__tests__\/)|(_test\.(go|py|rb|exs|dart)$)|(\/test_[^/]+\.(py|rb)$)|(_spec\.rb$)|(Tests?\.(java|kt|cs|php|swift)$)|(\/tests\/[^/]+\.rs$)|(\.feature$)/
const ABOUT_TESTS = /\b(prze|o)?test|\bspecs?\b|\be2e\b/i

const POINTER = `Before planning, writing or changing tests, load the \`${SKILL}\` skill with the Skill tool and apply its rules.`

// Keyed by loop: a subagent has its own context, so the main loop having read the skill does not cover it.
// The worker outlives a conversation (/clear and resume start a new one in it), so session.end clears all state.
const loaded = new Set()
const pointed = new Set()
const refused = new Set()

export function register(on) {
  on('session.end', async ($, e, next) => {
    for (const loop of [...loaded, ...pointed, ...refused]) forget(loop)
    return next(e)
  })

  // A compaction may summarize the skill text away, so that loop starts over. A precomputed or skipped one leaves the conversation as it is.
  on('session.compact', async ($, e, next) => {
    const outcome = await next(e)
    if (e.trigger !== 'precompute' && outcome.skip === undefined) forget(loopOf(e))
    return outcome
  })

  on('prompt.submit', async ($, e, next) => {
    if (SKILL_NAMES.includes(e.command?.name)) loaded.add(MAIN_LOOP)
    if (loaded.has(MAIN_LOOP) || pointed.has(MAIN_LOOP) || !ABOUT_TESTS.test(e.text)) return next(e)

    pointed.add(MAIN_LOOP)
    return next({ ...e, context: [...(e.context ?? []), POINTER] })
  })

  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    const answer = await next(e)
    if (SKILL_NAMES.includes(e.skill) && answer.deny === undefined && !answer.isError) loaded.add(loopOf(e))
    return answer
  })

  on('tool.call', { tool: ['Write', 'Edit', 'MultiEdit'] }, async ($, e, next) => {
    const loop = loopOf(e)
    if (loaded.has(loop) || refused.has(loop) || !TEST_FILE.test(e.file_path ?? '')) return next(e)

    // Refused once per loop, so a model that skips the skill is stopped before its first test edit, never locked out.
    refused.add(loop)
    return { deny: POINTER + ' Then retry this edit.' }
  })
}

function forget(loop) {
  loaded.delete(loop)
  pointed.delete(loop)
  refused.delete(loop)
}

function loopOf(e) {
  return e.agentId ?? MAIN_LOOP
}
