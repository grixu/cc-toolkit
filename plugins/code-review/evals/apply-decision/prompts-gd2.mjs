import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

export const { apply, restoreAnswers } = promptVersion({
  flipped: ['needs_owner_facts'],
  questions: {
    needs_owner_facts: binary(
      'Is this input enough to judge whether `proposed_fix` is the right fix for `problem`?',
      'The code, the problem and the change settle whether the fix is right.',
      'It depends on deployment or data state (whether a migration already ran, what a deployed service sends), on business, permission or product rules, on an outside system the code calls, or on intent the code leaves open.',
    ),
    remedy_choice: binary(
      'Is there another reasonable fix for `problem` that would give callers, users or stored data a different result than `proposed_fix`?',
      'Another fix is as defensible and behaves differently: another status code or error, a narrower or broader edit, keeping instead of removing.',
      '`proposed_fix` is the natural fix, and its alternatives differ only in naming or placement and give the same results.',
    ),
  },
})
