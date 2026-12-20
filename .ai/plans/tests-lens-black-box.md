# tests lens: black-box testing over helper-test spam

Source: the post https://x.com/paoloanzn/status/2124559290468110347 (agents unit-test every
helper; prefer black-box tests through the program's entry point, with golden files). The gap
analysis is from this session. The owner's own testing rules now say the same: black-box unit
tests through the module's public entry point, and golden tests for code that turns input into
output.

## Constraints from earlier rounds (`agent-engineering/experiment-log.md`)

- One edit per variant: `bk1` (four edits at once) raised noise across the whole lens and was
  rejected (2026-11-29).
- `redundant-test` stays limited to one unit and one entry point (`rd2`, owner decision
  2026-11-29). The cross-unit gap goes through `unwarranted-test`, not `redundant-test`.
  `c-433424cb-ratelimited` (an overlap between a caller and a helper that the owner deleted; the deleting
  commit is in case c-433424cb) is the first ground-truth (GT) item for it.
- `a4n`/`a4nh` (mocks of the app's own DB) is still open. This plan leaves
  `implementation-mirror` alone.
- Held-out sets 2–4 have been used. A confirmation run needs a fresh batch.

## Variants

### V1 `bb1`: `unwarranted-test` (e), the helper behind a public entry point

Reverted (owner, 2026-12-11): the steps below were applied, measured on held-out-5 and removed,
since (e) caught no owner deletion on real PRs and added invalid candidates (`experiment-log.md`).

- [x] In `references/rules/tests.md`, add a flag bullet after (d):

  > - **(e) a unit test of an internal helper.** The helper is *internal*: not exported at the
  >   base, or exported by this change with test files as its only importers. A black-box test
  >   (in the change or at the base) drives it through the module's public entry point with
  >   inputs that reach the helper's behaviour, and the helper is neither critical nor complex
  >   (as in (a)). The helper's test pins one step of the implementation. The entry-point test
  >   pins what the caller gets and still passes after a refactor that inlines the helper.

- [x] Suggested-fix line for (e): "delete `slug.spec.ts`; `import.e2e.ts:L30` drives the slug
  through `importFeed`".
- [x] Calibration. Extend the new-module line (L119) with "(b) to (e) still apply". Add:
  - Not a finding: a domain algorithm with edge cases the entry point cannot feed cheaply (a
    parser's error branches, a rounding rule), tested black-box through its own export. That is
    layering.
  - To `CANDIDATES`: the entry-point test's inputs may not reach the helper's branches.
- [x] Add one routing line to the `redundant-test` calibration, next to the existing (b)
  pointer: "a helper's new unit test that an entry-point test already pins is
  `unwarranted-test` (e)".
- [x] The rule rows in `tests.md` and `references/severity.md` keep their text ("guards
  nothing worth its cost" still fits). Grep `merge-contract.md` and `review-setup.md` for
  paraphrases of the (a) new-module exemption, and align them.

### V2 `gd1`: rewritten golden files and snapshots

- [x] (Snapshots and `testdata/` are `test` kind and reach the `tests` lens, per `scope.md`.) First check that golden files and snapshots reach the lenses at all. Coherence leaves
  snapshots out (`coherence.md:65`); see how `references/scope.md` and cr-prepare classify
  `__snapshots__/`, `*.snap`, `*.golden` and `testdata/` for the `tests` and
  `regressions` lenses. If they never reach a lens, record that and stop V2 here.
- [x] Add a read-protocol bullet, *Rewritten expectations*: for every expected-output file
  (golden file, snapshot) the change rewrites, each changed line follows from a source change in
  the diff. A line that follows from no source change is behaviour the change altered and
  hid. `HANDOFF` it to `regressions`, naming the golden line. Not a finding: lines that
  follow from the intended output change, and regenerated ids or timestamps.

### V3 `sm1`: `naming-module` · `style-mix` stops sending helpers out for their own test

- [x] In `references/rules/naming-module.md:140-145`, extract the helper for its own test only
  when it is a domain algorithm whose edge cases the class's public methods cannot reach
  cheaply. Otherwise the fix is "make it a private method; the class's tests reach it". Use
  positive wording: say what to do instead of listing what is forbidden.

## Measurement (per variant, against `head`)

- [ ] V1 GT (not done: needs mining private repos and owner labels; only `c-433424cb-ratelimited` exists): collect PRs where an agent added helper specs next to an entry-point test, and
  label which ones the owner deleted or kept. Starting points: `c-433424cb-ratelimited`, plus
  `code-review/real-runs` and the work monorepo commits that delete `*.spec.ts` files of
  helpers after review. Freeze the GT before the first scan, together with calibration items
  (helper specs the owner kept: domain algorithms).
- [ ] V1 run (waits on the GT): 8 fresh PRs, k=3, blind judges on both rule texts, `agg-rd.mjs`. Run it on an
  eval account with the most headroom.
  - Hypothesis: (e) catches the owner-deleted helper specs as findings or `CANDIDATES`;
    calibration fp and invalid extras stay at `head`'s level ±2.
- [x] V1 eval fixture: add one case to `evals/promptfooconfig.yaml`.
  - Flag: a new module whose specs test helpers that an entry-point test already pins.
  - No finding: a new parser with edge-case specs.
  - Run it through `scripts/run-evals.sh code-review <pattern>`.
- [x] V2 and V3 (V2 measured in evals 61/62; V3 has no `module` eval for `style-mix`, so it is unmeasured): run only the existing promptfoo evals for regressions or module, plus one
  fixture each. Real-PR GT for golden files is likely thin, so first check whether any exists.
- [x] For each variant, record the result in `experiment-log.md` (change, hypothesis,
  measure, result, decision). The owner decides promotion.

## On promotion

- [x] `CHANGELOG.md` `[Unreleased]`: one line per promoted variant.
- [x] Add a short amendment to ADR 0008 for (e), since it changes when a test should exist. (Removed with bb1, 2026-12-11.)
- [x] `/verify` before each commit; one commit per variant (`feat(code-review): …`). (gd1 and sm1 committed in PR #96; bb1 not promoted.)

## Left out on purpose

- `redundant-test` across units: `rd2` stands (owner decision).
- The `unwarranted-test` (b) "could pin" clause stays. It penalises only tests that boot an
  app, a DB or a browser, not a CLI harness.
- Flagging mock-heavy tests that do assert outcomes: `a4n`/`a4nh` covers this and is
  waiting on the owner.
- The "in-memory fake where it is cheap" fix in `implementation-mirror` conflicts with the
  owner's "DB runs for real" rule. Settle it within the a4n decision, not here.
