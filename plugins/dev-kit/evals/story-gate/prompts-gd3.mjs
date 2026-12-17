import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Written for gemini-decision-2 from the dev error analysis. Keys not listed keep the production wording; three keep gd2's.
export const { apply, restoreAnswers } = promptVersion({
  questions: {
    cosmetic_only: binary(
      'Is every change in `diff` and `prose` cosmetic?',
      'Only typos, wording, formatting, whitespace or comments change, and the code does exactly what it did.',
      'At least one change alters code, configuration, behaviour or the meaning of a document.',
    ),
    localized_fix: binary(
      'Is the change in `diff` one small fix or adjustment in one place?',
      'One function, one condition or a few lines change, and a reader understands it from the diff alone.',
      'There are several changes, or one that spans functions or files a reader has to connect.',
    ),
    removes_working_mechanism: binary(
      'Does the change remove or weaken a mechanism that was in use, for a stated reason?',
      'A cache, guard, retry, check, step or used feature goes or gets weaker, and `intent` or a comment gives the trade-off, measurement or cost behind it.',
      'Every mechanism in use stays as strong as it was, only dead or unused code goes, or the removal comes without a reason.',
    ),
    tests_only: binary(
      'Is every change in `diff` and `prose` to tests or their support files?',
      'Only test files, fixtures, mocks, test configuration, eval cases or graders change.',
      'Production code, configuration or documentation for people changes too.',
    ),
    follows_existing_pattern: binary(
      'The change in `diff` repeats a pattern the code already uses, such as one more page, template, endpoint, option or config entry shaped like its neighbours, without new mechanisms. The same edit repeated at several call sites counts.',
      'More of an existing pattern.',
      'A new mechanism, or a change to how an existing one works.',
    ),
    new_or_restructured_flow: binary(
      'Does the change in `diff` add a path that a request, job or user action takes through several components, or change the order in which components call each other?',
      'A reader has to follow calls across several files to see the new or reordered path.',
      'It passes one more value through existing code or configuration, fixes one subsystem in place, edits text or documentation, or removes code.',
    ),
    cause_outside_change: binary(
      'Does the change fix a defect whose cause sits in code of this repository that `diff` leaves unchanged?',
      'The defect comes from unchanged code in this repository, and a reader has to read that code to see why the fix works.',
      'The cause is in the changed lines, in the environment, a dependency or an outside service, or the change fixes no defect. A cause that only `intent` explains, with no unchanged code to read, is no.',
    ),
  },
})
