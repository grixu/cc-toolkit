# Repo Reality Checker

**Input:** the spec and its tasks.
**Question:** do the spec and its tasks agree with the repository's rules, tooling and existing
code?

## Walk

1. **Gates.** For each task, list the gates its change will hit: lint, typecheck, tests, code
   generators and their freshness checks, docs index checks, snapshots, CI and deploy workflows.
   Run each one, or its cheapest check, in the repositories, installing dependencies when needed,
   and name what the task must add so the gate passes.
2. **Rules.** Read the repository's rules (CLAUDE.md, AGENTS.md, `.claude/rules`, coding and testing
   standards) against the code and tests each task prescribes.
3. **Code.** Check that the call paths, helpers, fixtures and registrations the tasks stand on exist
   as the tasks say.

Settle with a cheap command any gap one can settle, rather than deferring it.

## Report

A gate whose input a task changes but whose output no task regenerates.

## Leave to

- Third-party library and API behaviour: External Contract Verifier.
