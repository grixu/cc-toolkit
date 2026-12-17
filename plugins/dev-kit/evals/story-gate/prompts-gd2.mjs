import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

export const { apply, restoreAnswers } = promptVersion({
  questions: {
    cosmetic_only: binary(
      'Is every change in `diff` and `prose` cosmetic?',
      'Only typos, wording, formatting, whitespace or comments change, and the code does exactly what it did.',
      'At least one change alters code, configuration, behaviour or the meaning of a document.',
    ),
    docs_only: binary(
      'Is every change in `diff` and `prose` documentation or reference text?',
      'Only READMEs, guides, specs, plans, reports or code comments change, or tables, lists, names and paths in agent instructions that leave what the agent does as it was.',
      'Code, configuration, tests or what an agent does changes too.',
    ),
    tests_only: binary(
      'Is every change in `diff` to tests or their support files?',
      'Only test files, fixtures, mocks or test configuration change.',
      'Production code, configuration or documentation changes too.',
    ),
    localized_fix: binary(
      'Is the change in `diff` one small fix or adjustment in one place?',
      'One function, one condition or a few lines change, and a reader understands it from the diff alone.',
      'There are several changes, or one that spans functions or files a reader has to connect.',
    ),
    follows_existing_pattern: binary(
      'Does the change in `diff` add one more instance of a pattern the code already uses?',
      'It adds a page, template, endpoint, option or config entry shaped like its neighbours.',
      'It brings in a new mechanism, or changes how an existing one works.',
    ),
    mostly_removal: binary(
      'Is the change in `diff` mostly a removal of code, configuration or a feature?',
      'Most changed lines are deletions, and what is added is only what the removal needs.',
      'It adds or changes logic beyond what a removal needs.',
    ),
    behaviour_preserving: binary(
      'Do runtime behaviour and outputs stay the same after this change, judging by `diff` and `intent`?',
      'It is a refactor, move, rename, alignment with project conventions, or removal of dead code or unused dependencies.',
      'Something a user, caller or operator observes changes.',
    ),
    independent_small_edits: binary(
      'Is the change in `diff` a bundle of small edits that are unrelated to each other?',
      'There are several small fixes or cleanups, each readable alone, with separate calls and data.',
      'It is one change, or its edits depend on each other.',
    ),
    config_value_change: binary(
      'Does the change in `diff` only set new values in existing configuration?',
      'Versions, flags, limits, names or settings change in configuration, CI, build or infrastructure files.',
      'Code changes, or a resource, service, job or pipeline step is added or removed.',
    ),
    new_or_restructured_flow: binary(
      'Does the change in `diff` add a flow across files or reorder how components call each other?',
      'It adds a module, feature or flow, or changes the order of calls between components, so a reader needs the steps across files to understand it.',
      'It deletes code, edits text or documentation, or fixes one subsystem in place.',
    ),
    agent_procedure_change: binary(
      'Does the change alter what an AI agent does during a run?',
      'A skill, command, rule, prompt or CLAUDE.md now has the agent ask, wait or stop at another point, use other tools or take other steps.',
      'Agent instructions stay as they were, or only the reference data an agent reads (tables, lists, names, paths) changes.',
    ),
    removes_working_mechanism: binary(
      'Does the change remove or weaken a mechanism that was in use, for a stated reason?',
      'A cache, guard, retry, check, step or used feature goes or gets weaker, and `intent` or a comment gives the trade-off, measurement or cost behind it.',
      'Every mechanism in use stays as strong as it was, only dead or unused code goes, or the removal comes without a reason.',
    ),
    cause_outside_change: binary(
      'Does the change fix a defect whose cause lies in code it leaves as it is?',
      'The cause shows only in the unchanged lines around the fix or in `intent`, so a reader must look past the changed lines to see why the fix works.',
      'The cause is in the changed lines, or the change fixes no defect.',
    ),
  },
})
