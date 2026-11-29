# Test Architect

**Input:** the tasks, against the spec.
**Question:** which test scenarios in the tasks do not check an acceptance criterion, and which
cannot run?

## Report

A finding is one of:

- an acceptance criterion of the spec that lands in no task;
- an acceptance criterion of a task, including an error or edge case the criterion names, with no
  scenario at all;
- a Then that would still pass if the behaviour broke;
- a level (unit, integration, e2e) that breaks the repository's testing rule;
- a scenario whose conditions cannot be met at its point of the build order (harness, code under
  test, e2e selectors).

## Settle first

Before calling a scenario unrunnable, look in the repositories for the harness, provider injection
or fixture that would let it run. When one exists, the scenario is runnable.

## Not a finding

- More coverage of a criterion that already has a scenario: another input value or case, edge
  values included.
- A check the tasks deliberately keep at branch level or move to a later stage: a recorded choice.

## Leave to

- Interface completeness: Public Interface Validator.
