# tests lens: rules from the refactor-tests skill

Source: https://github.com/marekkirejczyk/skills/tree/main/skills/refactor-tests (v0.11), analysed
in this session. It refactors a suite; we take only what tells a reviewer that a test the change
adds is at the wrong level, asserts too little, or asserts a step instead of a result.

## Constraints

- One edit per variant (`bk1` was rejected for four at once, 2026-11-29).
- bb1 (2026-12-11) passed its seeded eval and failed on real PRs: no recall, more invalid extras.
  So each variant first proves the pattern exists in real PRs (step 0), and its seeded eval is
  only a smoke test, never the promotion evidence.
- The owner's testing rules keep the app's database real and forbid in-memory fakes in its place;
  the skill's "fakes, not mocks" and "repository tests storage only, logic moves to the service"
  are left out for that reason (see *Left out*).
- Held-out sets 2–5 are used. A confirmation run needs a fresh batch (h6).

## Step 0: base rate in data we already hold

- [x] Grep the labelled data for each pattern below: `evals/local/tests-lens-ab/judge-*/`
  (h2–h5 extras with valid/invalid verdicts), `evals/local/tests-decision/filter.jsonl`, the
  diffs of `evals/local/tests-lens-ab/wt/*`, and `code-review/real-runs`. Count, per variant,
  real test hunks that show the pattern and whether the owner later changed them.
  - V1: a new request/e2e/browser test file with several cases that differ only in the input of
    one pure computation.
  - V2: `expect.any(`, `objectContaining`, `toMatchObject`, `toBeDefined()`, `toBeTruthy()`
    on a value the test builds itself.
  - V3: `toHaveBeenCalled*` on a repo-owned read (`find*`, `get*`, `load*`, `list*`) next to
    outcome assertions.
- [x] (2026-12-12: V1 0 instances; V2 and V3 common but kept by the owner, and the fixed cases are already caught by `test-fidelity` / `implementation-mirror`; all three stopped, see `experiment-log.md`.) Done when each variant has a count and up to 5 `pr:path:L` examples in `RUNS.md`. A
  variant with fewer than 3 real instances stops here; record it in `experiment-log.md` as
  "no base rate".

## Variants (each against `head`, one at a time)

### V1 `lv1`: `unwarranted-test` (b), cases pushed down to the fastest level

Today (b) deletes a slow test that adds no scenario. It says nothing about a new slow test whose
first case is a real new flow and whose other cases only vary a pure computation inside it.

- [ ] In `references/rules/tests.md`, extend (b): "or, past the first case of a new flow, cases
  that vary only the input of a pure computation inside it (a formatter, a price rule, a parser):
  the unit level proves each of them faster".
- [ ] Suggested fix for that clause: keep the first case, move the rest to unit tests of the
  computation, naming it — "keep `checkout.e2e.ts:L12`; move the five currency cases to
  `format-price.test.ts`".
- [ ] Calibration (not a finding): cases that differ in what the slow level sees (status, auth,
  wiring, a rendered element); a computation the project has no unit tests for by its quoted rule
  (that is (d)).

### V2 `wa1`: `mutation-gap`, a loose matcher where the test knows the value

- [ ] Add to the `mutation-gap` flag list: "the assertion matches a value the test itself built
  or can compute by type or partial shape (`expect.any`, `objectContaining`, `toMatchObject`,
  `toBeDefined`, `toBeTruthy`), so a wrong value passes". Fix: the whole value with `toEqual`.
- [ ] Calibration (not a finding): a value the test cannot know (a generated id, a token, a
  timestamp) matched by a pattern (`stringMatching`); a partial match whose other fields another
  test in the same file pins whole.
- [ ] Check the `severity.md` row for `mutation-gap` still fits; change it only if it does not.

### V3 `ra1`: `implementation-mirror`, an assertion that a read happened

Today a call assertion next to outcome assertions is cleared as "a side note".

- [ ] Narrow that calibration line: the side note is a write or an effect. An assertion that a
  repo-owned read was or was not made is a finding even beside outcome assertions, unless the read
  is the requirement (it costs money, counts against a rate limit, is what a cache saves); then
  the test's name says why.
- [ ] Suggested fix: delete the call assertion; the outcome assertions already show the result.

## Measurement per variant

- [ ] Seeded smoke eval: one recall and one calibration case in `evals/promptfooconfig.yaml`
  with a `cases/<name>/DEFECTS.md`, run through `scripts/run-evals.sh code-review <pattern>`.
- [ ] Real-PR run (only for variants that passed step 0): h6, 8 fresh PRs that contain the
  pattern plus calibration PRs, k=3, blind judges on both rule texts, `agg-rd.mjs`, on the eval
  account with the most headroom. Log every launch in `RUNS.md` first.
  - Hypothesis: the variant finds the step-0 instances (findings or `CANDIDATES`); calibration
    false positives and invalid extras stay at `head` ±2.
  - Cross-family check: GPT and GLM judges through Collegium, as for bb1.
- [ ] Record change, hypothesis, measure, result and decision in `experiment-log.md`. The owner
  decides promotion.

## On promotion

- [ ] `CHANGELOG.md` `[Unreleased]`: one line per promoted variant.
- [ ] `/verify`, then one commit per variant (`feat(code-review): …`).

## Left out on purpose

- Repository tests "storage only, logic in the service, fakes for services": it needs in-memory
  fakes of the app's DB, which the owner's rules forbid.
- Speed budgets and the per-file timing reporter: a reviewer reads a diff and never runs tests.
- "Test pure functions directly" as a rule of its own: without bb1's (e) there is no conflict,
  and `untested-behaviour` already decides when a missing test matters.
