import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// The production remedy question with one change for jev-1.16.0: the no criterion names the shape-only differences it read
// as a choice (which module or helper holds the code, how a duplicate is shared, two names offered for one rename).
// jv1's full rewording lowered declined fixes as much as applied ones.
export const { apply, restoreAnswers } = promptVersion({
  questions: {
    remedy_choice: binary(
      'Is there more than one reasonable way to fix `problem`, such that the choice between them changes behaviour, an interface or a contract?',
      'Another remedy is as defensible as the proposed one and would give callers, users or stored data different results: another status code or error, a narrower or broader edit, keeping instead of removing.',
      'The proposed fix is the natural one; the alternatives differ only in naming, placement, which module or helper holds the code, or how a duplicate is shared, and give the same results. A fix that offers two names for one rename is still one fix.',
    ),
  },
})
