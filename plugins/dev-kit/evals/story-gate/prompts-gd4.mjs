import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Written for gemini-decision-2 from the dev error analysis. Keys not listed keep the production wording.
export const { apply, restoreAnswers } = promptVersion({
  questions: {
    behaviour_preserving: binary(
      'Does everything that runs act the same after this change as before, judging by `diff` and `intent`?',
      'Products, tools, checks and AI agents do what they did, for example a restructure, rename, move or removal of what nothing uses.',
      'Something now acts differently: what a user, caller or operator observes, what a hook, lint rule or CI step catches, or what an AI agent is told to do.',
    ),
    mostly_removal: binary(
      'Judging by `diff` and `intent`, is the change mostly a removal of things that had no consumer?',
      'Most of it deletes code, configuration or a feature that nothing consumed, and what it adds is only what the removal needs.',
      'Whatever consumed the removed part now does without it, or the change mostly adds or changes logic.',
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
    follows_existing_pattern: binary(
      'Does the change in `diff` repeat a pattern the code already uses, without new mechanisms?',
      'More of an existing pattern, for example one more page, template, endpoint, option or config entry shaped like its neighbours. The same edit repeated at several call sites counts when each site gets the same existing call and what callers observe stays the same.',
      'A new mechanism, or a change to how an existing one works.',
    ),
  },
})
