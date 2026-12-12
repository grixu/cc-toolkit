---
paths:
  - "plugins/test-writing/**"
---
# test-writing: plugin conventions

## One home per rule

`skills/test-writing/SKILL.md` holds the rules every kind of test shares; each sibling file holds only what its kind of test adds, and, in the five test-type files, its **Cases** list. Before adding a rule, search all eight files and extend the entry that already covers it. A rule that only some kinds of test need goes in their files, never in `SKILL.md`.

The rules stay independent of language, test runner and mocking library: name the behaviour, and leave the syntax to the model.

## Mod

`hooks/register.ts` only points at the skill. It adds the pointer and refuses an edit at most once each per loop (main session or subagent) until a compaction, and never blocks a retry. A change to it comes with a test in `tests/register.test.ts`.

## Evals

`evals/` holds a `claude plugin eval` suite on a fixture repo that `evals/fixture-repo.sh` builds in plain JavaScript, so it needs no install or network. A behaviour change to the skill comes with a case that fails before it and passes after, and the README's eval command must keep passing. Grade with regexes over the produced files and the trace, and tool checks. Keep model judges out until one has been validated against hand labels.
