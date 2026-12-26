// Jev 1.16 wording, round 1; every question left out is asked as in production.
import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

export const { apply, restoreAnswers } = promptVersion({
  questions: {
    tests_only: binary(
      'Every change in `diff` and `prose` is to test code: test files, end-to-end page objects, fixtures, mocks, test helpers or test configuration, with production code unchanged.',
      'Only tests and their support files change.',
      'Production code, configuration or documentation changes too, or a new test harness or mechanism appears. A changelog or changeset entry that only describes these tests counts as part of them.',
    ),
    follows_existing_pattern: binary(
      'The change in `diff` only repeats what the code already does, such as one more page, endpoint or config entry shaped like its neighbours, or the same edit, already made elsewhere in the code, applied at each similar call, without new mechanisms.',
      'More of an existing pattern.',
      'A new mechanism, or changed conditions or steps in how an existing one works.',
    ),
    new_or_restructured_flow: binary(
      'The change in `diff` adds a module, feature or flow, or changes the order in which several components call each other, so a reader needs the steps across files to understand it. Changing only existing tests (new cases, updated assertions), deleting code, editing reference text or documentation, and fixing one subsystem in place are not a new flow.',
      'It adds a flow or reorders how components work together across files.',
      'No flow is added or reordered: it changes only existing tests, removes code, edits text, or changes things in place.',
    ),
  },
})
