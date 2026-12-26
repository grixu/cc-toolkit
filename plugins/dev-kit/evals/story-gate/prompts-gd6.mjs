import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Written for gemini-decision-2 from the pooled error analysis. Keys not listed keep the production wording; three keep gd4's.
export const { apply, restoreAnswers } = promptVersion({
  questions: {
    behaviour_preserving: binary(
      'Does this change keep the same mechanisms and the same results for everything that runs, judging by `diff` and `intent`?',
      'A refactor, move or rename: code or files now live somewhere else, while products, tools, checks and AI agents end up doing the same. Updating names, paths, tables and lists in documentation or agent instructions to point at the new place keeps it the same.',
      'A user, caller or operator gets a different result, a check catches something else, or agent instructions change when an AI agent asks or stops, or which steps or tools it takes, or the change adds a new mechanism or reorders how components call each other, even when results stay the same.',
    ),
    mostly_removal: binary(
      'Judging by `diff` and `intent`, is the change mostly the deletion of things that nothing still used?',
      'Most changed lines delete code, files, packages or configuration that `diff` or `intent` shows had no user left, because it was never used or was replaced by an earlier change, and what is added only tidies up after the removal.',
      'Whoever or whatever used the removed part until this change now does without it, or the removed part was itself a job, step or check that still ran, or the change mostly adds or changes logic, or nothing in `diff` or `intent` shows the deleted part was unused.',
    ),
    follows_existing_pattern: binary(
      'Does the change in `diff` repeat a pattern the code already uses, without new mechanisms?',
      'More of an existing pattern, for example one more template, option or config entry shaped like its neighbours. The same small edit repeated at each place that makes one kind of call counts only when callers get the same results as before. Results stay the same when only log or debug lines change, not messages, errors or exit codes users see, nor records the product keeps.',
      'A new mechanism, a change to how an existing one works beyond its log or debug lines, different messages, errors, exit codes or kept records, or a new capability: a new endpoint or screen, or an action that is handled or recorded for the first time.',
    ),
    cause_outside_change: binary(
      'Does the change fix a defect whose cause lies in code it leaves as it is?',
      'The cause shows only in the unchanged lines around the fix or in `intent`, so a reader must look past the changed lines to see why the fix works.',
      'The cause is in the changed lines, or the change fixes no defect.',
    ),
    localized_fix: binary(
      'Is the change in `diff` one small fix or adjustment in one place?',
      'One function, one condition or a few lines change, and a reader understands it from the diff alone.',
      'There are several changes, or one that spans functions or files a reader has to connect.',
    ),
    tests_only: binary(
      'Is every change in `diff` and `prose` to tests or their support files?',
      'Only test files, fixtures, mocks, test configuration, eval cases or graders change.',
      'Production code, configuration or documentation for people changes too.',
    ),
  },
})
