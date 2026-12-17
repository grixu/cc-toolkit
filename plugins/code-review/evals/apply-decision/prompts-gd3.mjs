import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Written for gemini-decision-2 from the dev error analysis: owner facts named one by one, with code that is not shown
// ruled out, and a remedy choice only when the results differ.
export const { apply, restoreAnswers } = promptVersion({
  questions: {
    needs_owner_facts: binary(
      'Does deciding whether `proposed_fix` is right depend on something only the code\'s owner knows: deployment or data state, a business, permission or product rule, the behaviour of an outside system, or intent the code leaves open?',
      'The fix is right or wrong depending on one of these owner facts, for example whether a migration already ran, what a deployed service sends, or which users a rule should cover.',
      'A reviewer reading the code could settle it. Code or call sites the input does not show, a short fix description and a fix spread over several files are not owner facts. When `proposed_fix` is empty, judge the fix that `problem` implies.',
    ),
    remedy_choice: binary(
      'Would the code\'s owner have to choose between fixes for `problem` that give callers, users or stored data different results?',
      'Another fix is as defensible as `proposed_fix` and changes what callers, users or stored data get: another status code or error, a narrower or broader edit, keeping instead of removing.',
      '`proposed_fix` is the natural fix. Other fixes differ only in shape, naming, placement or helper structure, such as another way to batch, cache or extract the same code, and give the same results.',
    ),
  },
})
