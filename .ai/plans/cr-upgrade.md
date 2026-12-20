# code-review upgrade (`feat/cr-upgrade`)

The branch adds two always-on sweeps to code-review and measures them before they ship:
`coherence` from code to prose, and a `tests` lens that judges whether a test should exist.
Measurements and decisions are in `plugins/code-review/agent-engineering/experiment-log.md`. The
A/B harness and its data live in `plugins/code-review/evals/local/tests-lens-ab/` (git-ignored,
pinned in R2 via `plugins/code-review/evals/eval-data.json`). Its `RUNS.md` lists every command run.

Sub-plans:
- `coherence-doc-drift-recall.md`: coherence sweeps (done).
- `tests-lens.md`: the `tests` lens (done).
- `tests-lens-book-rules.md`: rules from Khorikov and *BDD in Action* (Batch A decided, C open).

## Done

- [x] `coherence` sweeps from code to prose on every change, with recall and calibration evals.
- [x] `tests` lens (ADR 0008): the whole `tests` family moved out of `readability`, plus
  `unwarranted-test`, `obsolete-test`, `implementation-mirror`, `mechanism-name`,
  `redundant-test` and `untested-behaviour`, with evals.
- [x] Tests-lens fixes, each measured blind (e2–e6, pr1, the moved-code exemption, merge keeping
  undecided candidates, a lens reading every listed file before it writes).
- [x] `cr-scan` header defines M in `files judged: N of M` as the `scope.json` file count.
- [x] rd2: `redundant-test` only between tests of one unit and entry point. Held-out-3: detection
  13 → 13, invalid extras 11 → 5, calibration fp 3 → 0.
- [x] Judges grade against both variants' rule texts (`judge-rules/<name>/`); excluded GT items are
  re-checked per variant. Re-grading bk1 moved 1 of 117 verdicts.
- [x] Judges see where the two rule texts differ: `blind3.sh` writes `judge-rules/<name>/diff.txt`
  and the overrides send the judge there first (2026-12-01). Unmeasured until the next judge round.
- [x] `verify` runs mod tests on a copy of each plugin without `evals/local/` and `evals/cases/`
  (more than 1000 `.test.ts` fixtures there broke `claude plugin test`).
- [x] Book rules, Batch A: bk1 (A1–A4 together), A1 alone, A4 (`a4`, narrowed `a4n`) all rejected.
  `tests.md` stays at rd2.

## Tests lens

- [ ] **`test-structure` lost reach in the move to `tests`.** The old `readability-tests` lens
  still catches 5 of the 7 held-out-2 items (21 hits + 1 candidate of 28); `tests` caught 0 of 56
  and clears them as "legitimate progressions". `a1` (A1 alone, 2026-11-30): detection 9 → 9 of
  44; it gains 1-tokensview (3/4) but its own "expensive to rebuild" clause still clears the four
  DB-backed items the owner fixed. A next try drops the cost condition and keeps only "the next
  act needs the state just asserted". Needs a fresh PR batch to confirm.
- [ ] **A2 and A3 are unmeasured on their own.** Combined in bk1 they came with invalid extras
  11 → 23 across every rule; A3's re-derived-value bullet is the one that caught c-cb36c801-problem.
  Measure singly only if A1 holds.
- [ ] **"Fix the title instead of deleting the kept test" is uncovered.** rd2 fixed the delete
  direction across units, but on c-cde4e903 the owner kept the cache-key test and fixed its title;
  no rule says to prefer that.
- [ ] **Owner decision: GT edits for c-604c9aba-ceh and c-395025e5-invite** (proposals in
  `analysis/gt-review-1129.md`, not applied). c-604c9aba-ceh is fixture naming (`readability`), so
  exclude it. c-395025e5-invite overstates the problem: the guard does pass staff holding
  `admin:organization:roles_grant`, and the owner only retitled, so rewrite it as a test-fidelity
  title item.
- [ ] **Batch C: `unreliable-test`** (fixed waits, order-dependent tests, cleanup after the last
  assertion). Needs GT items first; c-cb36c801-flaky, the c-a679ea4a teardown and c-b3a33c7e-envleak are the seeds.
- [ ] **`simplicity-types.md:L153` flags a single-implementation interface** even when it is the
  mocking seam for an outside dependency (Khorikov ch08). Separate change, other lens.
- [ ] **Watch c-68932b14-alr in the next full A/B.** Cleared by misapplying the project's
  `organizationId` `where`-clause rule; if misses stay at 2/8 or more, rerun at k=8 before
  touching the conventions clearing.

## Scanner (`cr-scan`)

- [ ] **Heading drift.** 2 of 16 `pr1` runs on c-68932b14 and one bk1 run on c-68932b14 used another heading
  than `## FINDINGS — primary`. Merge and judge coped; watch whether it comes back.
- [ ] **Header total fix is unmeasured.** Check the next runs' `files judged: N of M` against
  `scope.json`.

## Eval harness

- [ ] **A human check of the judges is still open.** The model panel (Fable 5.2, GPT-6.2 Astra,
  GLM-5.4) agrees with the judge on 24 of 26 decisive rows, but their errors can be correlated;
  `judge-validation/sample.md` stays ungraded. The panel also only covered the old rule text.
- [ ] **No unseen PR batch is left.** Held-out-3 has seen rd2 and A4; held-out-4 has seen a4n.
  The next confirmation (e.g. an A1 retry) needs a fresh batch.
- [ ] **`run-merge.sh` still uses `--output-format json`**, so merge failures have no transcript.

## Ship

- [ ] Delete `plugins/code-review/evals/local/tests-lens-ab/.tokens.sh` (git-ignored, holds
  cached OAuth tokens).
- [ ] Squash the `fixup!` commits or leave them to the squash merge, run `/verify`, push
  `feat/cr-upgrade` and open the PR.
- [ ] Release through the `release` skill once merged, when the owner asks.

## Rejected (do not retry without new evidence)

- Sharding the tests lens across parts on big diffs: +41% cost, same recall, more noise.
- Jev / Gemini Decision as a filter or direct judge of tests: AUC 0.6–0.74.
- Merge re-checking the lens's clearings (`rc`): +2 GT items, +3 invalid bullets, +1 calibration
  false positive, and the "moved code" clearing it targeted stayed.
- Union of two scans: +7 pp detection on held-out-2 at 2× cost; misses there are stable.
- `rd`: keep the caller-side copy of an overlap: calibration fp 2 → 6 on the dev set.
- `bk1`, the four book edits at once: detection 41 → 42 (with c-cb36c801-problem), invalid extras
  11 → 23, calibration fp 2 → 3.
- A4 (stop clearing call-argument-only tests on the app's own ORM and on third-party filter
  arguments), as `a4` and narrowed `a4n`: on held-out-4 detection 32 → 30 of 51 and invalid
  `implementation-mirror` 1 → 6, mostly a Prisma `update` data assertion the owner kept (c-2471d63e).
