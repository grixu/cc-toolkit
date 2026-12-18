import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Written for jev-1.16.0 from the baseline error analysis: it read alternatives that differ only in shape, and fixes that
// offer two names for one rename, as a choice the owner has to make.
export const { apply, restoreAnswers } = promptVersion({
  questions: {
    remedy_choice: binary(
      "Would the code's owner have to choose between fixes for `problem` that give callers, users or stored data different results?",
      'A second fix is as defensible as the proposed one and changes behaviour, an interface or a contract: a different error or status, a narrower or broader change, keeping instead of removing.',
      'The proposed fix is the natural one. Other fixes differ only in shape, such as naming, placement, which module or helper holds the code, or how a duplicate is shared, and give the same results. A fix that offers two names for one rename is still one fix.',
    ),
  },
})
