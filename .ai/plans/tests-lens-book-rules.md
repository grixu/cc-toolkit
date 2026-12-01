# tests lens: rules from Khorikov and BDD in Action

Source reviews (2026-11-29): `plugins/code-review/evals/local/tests-lens-ab/analysis/khorikov.md`
(*Unit Testing: Principles, Practices, and Patterns*) and `analysis/bdd.md` (*BDD in Action*, 2nd ed.).
Each edit below is something a reviewer can flag from a diff plus one hop. It is measured before it
lands, because new flag conditions are where this lens's false positives have come from.

## Batch A: edits to existing rules (one variant, `bk1`)

- [x] A1 `test-structure`: narrow the progression clearance. Act → assert → act counts as a
  progression only when the next act depends on the state just asserted. Otherwise the test holds
  separate scenarios: split it (Khorikov ch03/ch08, BDD ch07). Targets the 0/56 held-out-2 loss. Rejected as written: `a1` detection 9 → 9 of 44 (2026-11-30).
- [ ] A2 `test-fidelity`: flag an `expect` inside an `if`, a `catch` or a loop that may run zero
  times, and a new test with no assertion at all (Khorikov ch01/ch03). Open in `cr-upgrade.md`: measure alone only after A1 holds.
- [ ] A3 `implementation-mirror`, new bullets:
  - a test that reaches a private member (`(sut as any)._x`, `sut['priv']()`, `@ts-expect-error`)
    or an export the same diff added only for the test;
  - an expected value recomputed with the code's own formula (Khorikov ch05/ch11).
  Exempt: Go/Rust in-module tests and members a framework calls. Open in `cr-upgrade.md`: measure alone only after A1 holds.
- [x] A4 `implementation-mirror` calibration (conflict): the third-party clearing covers calls
  other systems observe (email, queue, a third-party API's writes). It does not cover the app's own
  database/ORM, or a read call's filter argument when the returned rows can be asserted (Khorikov
  ch05/ch08 managed vs unmanaged). Fixes the 4598-mig clearing. Rejected: `a4` and narrowed `a4n` raised invalid `implementation-mirror` on held-out-3 and held-out-4 (1 → 6, 2026-12-01).
- [x] Build `variants/bk1` = HEAD plugin + A1–A4. Run the dev set k=4 against the existing `all`
  cells, then blind judge (judge-brief + `unkillableAsks`), using the RUNS.md protocol. About $80. Ran on all 8 old-set PRs: detected 41 → 40, invalid extras 11 → 23, calFp 2 → 3; bk1 rejected as a whole (experiment-log 2026-11-29).
- [x] Ablate any of A1–A4 whose effect is unclear (k=4 on the PRs it touches). A1 and A4 ablated; A2 and A3 wait on A1.
- [x] Keep or revert per edit. Keep only on a gain with invalid extras and calibration FP no worse. None kept.

## Batch B: test-level choice (handed to the held-out-3 experiment)

- [x] `redundant-test`'s default keeps the cheapest test that sees the behaviour, not the one
  closest to the user. `unwarranted-test`'s "any e2e at any change size" clearance narrows to user
  journeys and what only the UI shows (Khorikov ch08, BDD ch10/ch13). Sent to the `heldout3`
  agent, because its overlapping-tests experiment edits the same sections. Adopt only through that
  experiment. Done as rd2: overlap counts only within one unit and entry point; the closest-to-user default was dropped.

## Batch C: new rule `unreliable-test` (later, separate)

- [ ] Fixed waits (`waitForTimeout`, `cy.wait(n)`, `sleep`), a test reading state another test
  wrote (or serial mode added for that), cleanup on the last line that a failing assert skips
  (BDD ch07–ch10/ch13). There are no GT items for it yet: build a few from held-out-3 or the dev
  PRs, and measure precision first.

## Confirmation

- [x] Combine the kept Batch A edits with the kept held-out-3 experiment edits. Confirm them once
  on held-out-3, which stays unread until then. Moot: no Batch A edit was kept; rd2 confirmed on held-out-3.
- [x] Log each decision in `plugins/code-review/agent-engineering/experiment-log.md`, add the
  CHANGELOG entry, and update `TODO.md`. Logged; no CHANGELOG entry, since `redundant-test` is itself unreleased; open items moved to `cr-upgrade.md`.

## Not adopted

Style ranking (output > state > communication), Humble Object, "mock only types you own",
`should`/`beforeEach` naming, DB setup patterns, outside-in TDD (it contradicts the measured
`unwarranted-test` (a)), Gherkin and Screenplay structure, personas, tags. These are design or
process advice that a reviewer cannot flag on a test diff. The `simplicity-types.md` conflict
(single-implementation interfaces that are mocking seams) is outside this lens: it is a follow-up.
