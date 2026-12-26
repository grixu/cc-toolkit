import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'
import { apply as gd3 } from './prompts-gd3.mjs'

// gd3's owner-facts question, which stopped gemini-decision-2 reading sites outside `code` as missing facts, and a remedy
// question that also counts a narrower edit when the fix reaches past the change: gd3 applied fixes the owner skipped
// for their reach.
const owner = gd3({ input: {}, questions: { needs_owner_facts: {} } }).questions.needs_owner_facts

export const { apply, restoreAnswers } = promptVersion({
  questions: {
    needs_owner_facts: owner,
    remedy_choice: binary(
      "Would the code's owner have to choose between fixes for `problem` that give callers, users or stored data different results, or between `proposed_fix` and a narrower edit?",
      'Another fix is as defensible as `proposed_fix` and changes what callers, users or stored data get: another status code or error, keeping instead of removing. Or `proposed_fix` reaches code outside `change.changed_files`, such as other modules or every call site of a function, while an edit inside the change would also settle `problem`.',
      '`proposed_fix` is the natural fix and stays inside the change, or reaching outside it is the only way to settle `problem`. Other fixes differ only in shape, naming, placement or helper structure, such as another way to batch, cache or extract the same code, and give the same results.',
    ),
  },
})
