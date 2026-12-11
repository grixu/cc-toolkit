const SKILL = 'test-writing:test-writing'

const TEST_FILE = /(\.(test|spec)\.[^/]+$)|(\/__tests__\/)|(_test\.(go|py)$)|(\/test_[^/]+\.py$)|(\.feature$)/
const ABOUT_TESTS = /\btest|przetest|\bspecs?\b|\be2e\b/i

const POINTER = `Before planning, writing or changing tests, load the \`${SKILL}\` skill with the Skill tool and apply its rules.`

// Keyed by loop: a subagent has its own context, so the main loop having read the skill does not cover it.
const loaded = new Set()
const reminded = new Set()

export function register(on) {
  on('prompt.submit', async ($, e, next) => {
    if (e.command && e.text.includes(SKILL)) loaded.add('main')
    if (loaded.has('main') || reminded.has('main') || !ABOUT_TESTS.test(e.text)) return next(e)

    reminded.add('main')
    return next({ ...e, context: [...(e.context ?? []), POINTER] })
  })

  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    if (e.skill === SKILL) loaded.add(loopOf(e))
    return next(e)
  })

  on('tool.call', { tool: ['Write', 'Edit', 'MultiEdit'] }, async ($, e, next) => {
    const loop = loopOf(e)
    if (loaded.has(loop) || reminded.has(loop) || !TEST_FILE.test(e.file_path ?? '')) return next(e)

    // Refused once per loop, so a model that skips the skill is stopped before its first test edit, never locked out.
    reminded.add(loop)
    return { deny: POINTER + ' Then retry this edit.' }
  })
}

function loopOf(e) {
  return e.agentId ?? 'main'
}
