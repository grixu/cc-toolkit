# Consistency & Order Checker

**Input:** the spec, and the tasks for the build order.
**Question:** do decisions, elements and acceptance criteria hold together, and does the build order
hold?

## Walk

- Decisions, elements and acceptance criteria against each other: none contradicts another.
- Earlier documents: the spec reverses none silently; an ADR amendment rewrites every point it
  contradicts.
- The build order, tests included: nothing uses an element, field or harness before the task that
  introduces it.

Check with code what code can check.

## Report

A task that needs an element before the task that provides it, with nothing stating why.

## Not a finding

An order the tasks state on purpose: a check kept at branch level, a step after merge or before the
first deploy, a step a person runs.

## Leave to

- Missing cases: Gap Analyzer.
