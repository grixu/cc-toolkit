# Refactoring tests

Refactoring tests moves each behaviour to the fastest level that can prove it, removes what is
proven twice, and keeps every behaviour of the production code as it is today.

## Goal

The **scope** is what you were asked to refactor: a file, a class, or a branch's changes. You are
done when:

1. Every test in scope follows the rules of its type's file and of [SKILL.md](SKILL.md).
2. Every case its type's **Cases** list names has a test of its own.
3. Every test in scope outside unit tests has a **verdict** in your notes.
4. The suite passes, in random order and one test at a time.

Work in this order: verdicts, then the type's rules and cases. Each test gets polished only once
it has its final level.

## Push down

The ladder, fastest first: unit, integration, end-to-end. For each test in scope that is not a
unit test, try the fastest rung first and stop at the first that can prove what the test checks.
Write a one-line **verdict**: _stays_ (what only this level proves), _moves_ (to which level) or
_removed_ (the faster test that covers it).

| Level | Stays at this level | Moves down |
|---|---|---|
| End-to-end | One journey per critical flow, and what needs a real browser | Edge cases and logic |
| Integration | Each outcome once, each outside system's wiring, each follow-up effect, concurrency guarantees | Every further reason for the same outcome; decisions, to pure functions |

**Extract to test.** Pull out a small pure function when the code holds a real decision (a branch,
a calculation, a parse) and the function gets a name from the domain. Move the code unchanged and
keep it reachable through its module's real interface. When a test can move only by changing
logic, its verdict is _stays_.

**Remove duplicates.** A test whose every assertion a faster or same-level test already proves is
removed, slowest first. Change and delete only tests in scope; report a duplicate outside the
scope with the test that covers it.

**Proof.** A test moves or goes only after the proof, one check per thing it asserted:

1. Name the faster test that covers it, writing that test first if it does not exist yet.
2. Break that behaviour in the production code, and confirm a remaining test goes red.
3. Revert the break.

With no red test, the verdict is _stays_.

## Semantics stay

A refactor keeps the code's **semantics**: every caller sees the same answers, errors, writes and
calls as before. Within that, change tests and production code alike: rename, move, split,
extract a pure function, change a signature with every caller.

Work in **rounds**: one change at a time, then the linter and the suite, green before the next
round. A test that goes red after a round means the round changed behaviour: undo it and take a
smaller step.

**A bug found while refactoring stays in the code.** Report it, **pin** today's behaviour with a
test named for what happens today, and next to it write the test for the right behaviour, named
for the bug and marked skipped through the runner's own skip. The fix then only unskips it and
deletes the pin.

## Report

In your final summary, and in the PR description when there is one:

- each test moved or removed, with the test that now covers it;
- each pinned bug;
- duplicates outside the scope, each with the test that covers it.
