# code-review — experiment log

Append-only. One entry per behaviour-changing change (prompt, tools, retrieval, model, code
in the agent loop). Record failures too — they stop the team repeating them.

The real-PR A/B harness lives in the git-ignored `evals/local/coherence-sweep-ab/`
(`run-matrix.sh`, `blind.sh`, `aggregate.sh`, ground truth in `gt-resolved.json`). Dev set:
PRs 4472, 4598, 4183, 4276, 4427, 4511 of console-monorepo, read while the rules were written.

<!-- template:
## YYYY-MM-DD — <short title>
- Change:
- Hypothesis: (which failure mode, why this should help)
- Eval: <suite/command>, dataset <name@version>
- Result: <metric before → after>, regressions: <none / list>
- Cost/latency impact:
- Decision: keep / revert / iterate
-->

## 2026-11-26 — Coherence sweeps from code to prose (b3e433ae)
- Change: `coherence.md` sweep over both diff sides and changed formats, count and exclusive
  claims checked against the whole set, outcome checks, clearances cite `path:L`, no
  "pre-existing prose" skip, blocked search reported; `spec.md` stale-spec; merge keeps caused
  doc-drift primary.
- Hypothesis: 9 coherence-era misses from the 85-run error analysis come from shallow
  clearances, `+`-only identifier lists and merge demotion; the sweep moves recall on them.
- Eval: real-PR A/B, dev set above, 11 scored GT items, Opus 5.5, k=4, blind judge per PR.
  Run 1 (mixed Opus/Sonnet, k=2) discarded as confounded.
- Result: recall 24/44 → 29/44; paired 5 candidate-only vs 0 baseline-only (sign test
  p≈0.06); GT hits reaching the report 22 → 29. Reported-extras precision 97% → 94%. Gain
  only on 4427 (counts) and 4472 gt3 (inventory). gt0, gt1, gt2 0/8 in both variants.
  Regression: dev-only seeder flagged as breaking `usage-evaluation.mdx:L87` on 4511, 4/4
  candidate runs, 2 as primary.
- Cost/latency impact: scans $47 → $57 (+21%), p50 155 s → 172 s.
- Decision: keep, iterate — fix the seeder regression, then gt0/gt1, then confirm on held-out.

## 2026-11-26 — Exclusive claims scoped to the context they speak about
- Change: one sentence in `coherence.md` doc-drift count/exclusive bullet — a dev-only
  seeder, test, fixture or one-off script does not break a claim about the running system
  unless the sentence is about that context.
- Hypothesis: the 4511 false positive (`usage-evaluation.mdx:L87` vs dev seeder
  `local-dev-init.service.ts:L554`) comes from "check every call site" with no scope; scoping
  removes it (4/4 → ≤1/4) while the same-line real drift "namespace never reused" stays 4/4.
- Eval: real-PR A/B, 4511 only, variant `s1` vs run-2 candidate, Opus 5.5, k=4.
- Result: seeder false positive 4/4 → 0/4 (every run clears L87's write claim citing the
  running create/rename/delete paths; t4 names the seeder as dev-only). Bonus "never reused"
  found 4/4 → 4/4, reaching the report as primary 2/4 → 3/4. Invalid findings reaching the
  report 3 → 0; valid reaching the report 2 → 4 (one new real drift, `usage-evaluation.mdx:L61`).
  New invalid candidates (6) all stayed in Not flagged. Judge: `judge/4511-s1.json`, not
  blind (single variant), precedent `judge/4511.json`.
- Cost/latency impact: $1.83 → $1.83 per run, p50 ≈ 153 s.
- Decision: keep.

## 2026-11-26 — Enumerated clearances for quantified and outcome claims
- Change: `coherence.md` "A clearance cites the code too" — clearing a count, exclusive or
  outcome claim lists the Grep and every member checked (every write of the stated value for
  an outcome); one listed site makes it a `CANDIDATE`.
- Hypothesis: gt0 (4472 "never fetches", second fetch path unchecked) and gt1 (4598 pool set
  to 0 outside the function the doc names) are 0/8 because the clearance stops at the first
  matching site although the rule already says "Grep every call site"; making the
  enumeration part of the output moves both from 0/4 to ≥2/4, with 4472 gt3 and 4598
  extras' precision not worse.
- Eval: real-PR A/B, 4472 and 4598, variant `s2` vs run-2 candidate, Opus 5.5, k=4. Judges
  `judge/4472-s2.json`, `judge/4598-s2.json` (not blind, precedent = run-2 judge files).
- Result: gt0 0/4 → 1/4 (report-only), gt1 0/4 → 0/4, 4472 gt3 2/4 → 1/4; GT total 2 → 2.
  Valid extras reaching the report 16 → 16, invalid 0 → 0. Clearances do list sites now,
  but on gt0 three runs still listed only `flags.service.ts:L46` for "never fetches", and on
  gt1 every run enumerated `convergeFrozenState` and stopped.
- Cost/latency impact: $25.65 → $22.25 for the 8 runs; p50 ≈ 216 s vs 203 s.
- Decision: revert — the target did not move beyond noise. gt0/gt1 stay a capability gap at
  the prompt rung; the next rung is structural (a separate step that enumerates the paths
  behind each quantified claim before judging), worth trying only if more misses of this
  shape turn up.

## 2026-11-27 — Held-out confirmation of the final rules (HEAD 8745c0ac + seeder scope)
- Change: none new; confirms the sweep entry and the seeder-scope entry together against
  the pre-sweep rules.
- Hypothesis: the dev-set recall gain (24/44 → 29/44) carries over to PRs the rules were not
  written from.
- Eval: real-PR A/B, held-out set `prs-heldout.tsv` / `gt-heldout.json` (4115, 4168, 4268,
  4281, 4626; GT 100–110), Opus 5.5, k=3 (k=4 on 4115 and 4168: both OAuth tokens hit the
  5-hour limit on trial 4), blind judge per PR. Outputs and judges in `heldout/`.
- Result: recall 16/36 → 24/36; paired per (PR, trial) +1 ×8, +2 ×1, 0 ×6, −1 ×2. The gain is
  the changeset check: gt102, gt104, gt108 0/10 → 10/10. Without those, recall 16/27 → 14/27:
  gt109/gt110 (counts in a doc outside the diff) +2, gt106 +1, but gt100 (401 schema in
  `openapi.json` vs the new error envelope) 2/4 → 0/4 — three runs cleared it as "the DTO
  moved unchanged" — and gt107 (a "verbatim" source block in a doc in the diff) 2/3 → 0/3.
  gt103 (pre-existing wrong policy-id spelling) 0/3 in both. Valid extras 46 → 100, reaching
  the report 31 → 88; invalid reaching the report 0 → 2 (both treat a frozen SPEC as live).
- Cost/latency impact: $2.26 → $2.92 per run (+29%), p50 193 s → 254 s (+31%).
- Decision: keep. The held-out set confirms more recall and twice the valid findings, but
  for doc drift itself it does not: the doc gain on the dev set did not carry over, and two
  in-diff checks regressed, possibly because the wider sweep takes attention from deep
  reads of the diff's own docs (one hypothesis, not yet tested). Next experiment, if any:
  scope the sweep's per-hit work so in-diff claim artifacts are judged first.

## 2026-11-27 — Dedicated `tests` lens (`tests.md`, six new rules; `readability-tests` → `readability`)
- Change: a new `tests` lens takes the three tests rules and adds `unwarranted-test`,
  `implementation-mirror`, `mechanism-name`, `redundant-test`, `obsolete-test` and
  `untested-behaviour`; an explicit project test-scope rule may raise `unwarranted-test`.
- Hypothesis: the old lens never raises "this test should not exist" (0/18 in the 65-run
  error analysis, `tests-lens/results/t0–t5`); the new rules catch those without false
  positives on known-good tests and without losing the moved rules.
- Eval: real-PR A/B, dev 4126, 4598, 4281, 4474 / held-out 4342, 4115, 4472, 4268, baseline
  HEAD 1fa0d643 vs working tree, Opus 5.5, k=4, one blind judge per PR (blinding partial:
  the new rule names give the variant away). `evals/local/tests-lens-ab/` (`gt.json`,
  `judge/`, `results.json`).
- Result: GT catches dev 0/32 → 18/32, held-out 0/28 → 15/28 (human-evidence items dev
  0/28 → 17/28; held-out has one, 0/4 → 0/4). 15 of the 17 `unwarranted-test` catches sat
  in CANDIDATES, and the merge moved 21 of 23 such candidates to `Not flagged`, deciding
  them against `merge-contract.md`. Moved rules: dev 5/12 → 7/12, held-out 6/8 → 2/8
  (4342-cache 3/4 → 0/4, the 250 ms boundary cleared on false grounds). Calibration false
  positives 0 in both. Primary extras precision 87% → 95% (71/82 → 91/96).
  `implementation-mirror` gave 7 invalid candidate extras; 4281-notify (a spec mocking the
  repo's own `useNotification`) was cleared 4/4 as "the observable effect".
- Cost/latency impact: $69.88 → $72.83 for 32 runs (+4%); p50 149 s → 187 s (+25%).
- Decision: keep the lens, fix before release: (1) cr-merge must keep an unsettled
  `unwarranted-test` / `implementation-mirror` candidate in CANDIDATES — re-run only the
  merge on the existing `out/*/candidate-t*/ctx` to confirm; (2) the held-out mutation-gap
  regression on 4342 needs a look before claiming the moved rules are intact; (3) narrow
  the observable-effect exception to calls that leave the repo (queue, HTTP, notifier of a
  third party), not the repo's own modules.

## 2026-11-27 — Merge keeps test-value candidates as report-only bullets
- Change: `merge-contract.md`: an `unwarranted-test` / `implementation-mirror` candidate becomes
  its own bullet (`keep or delete — <what to weigh>`), report-only; the merge may clear it only
  on a fact the Scanner lacked (the target had tests at the base, a named test reaches the same
  cases), never on a reason for keeping the test.
- Hypothesis: the tests-lens A/B lost 21 of 23 GT candidates to `Not flagged` because the
  report had no home for an undecided candidate; giving it one moves them into the body
  without bullets on known-good tests.
- Eval: merge-only re-run on the 32 saved candidate scans (`outm-m1/`, variant `m1`), Opus 5.5;
  judge `judge/merge-m1.json` (not blind: one variant).
- Result: GT recall items in the report body 22 → 38 of 60 item-trials. Of 38 `keep or delete`
  bullets, 29 fair, 5 unfair, 4 unsure. Unfair: 2 rest on a scanner's false "no tests at the
  base" (4115), 2 hit calibration tests (4268 cron batching, 4472 90-day window), 1 an e2e
  test the rule exempts (4598). Still cleared: 4281-notify (4/4), 4474-pfpn (4/4), 4268-mctrl.
- Cost/latency impact: $26.91 for 32 merges; scans unchanged.
- Decision: keep. A wrong bullet costs the user one "keep"; a cleared one cost a teammate's
  review. Next: the merge should check a scanner's "untested at the base" claim before it
  renders the bullet, since that fact carries the rule.

## 2026-11-27 — Moved-code exemption limited to asking for a missing test
- Change: `tests.md`: "code the change only moved" exempts asking for a test that does not
  exist, never a test the change adds or edits; `mutation-gap` also covers a new test of a
  moved decision.
- Hypothesis: the held-out regression on 4342-cache (3/4 → 0/4: "not judged as mutation-gap on
  moved code") comes from the `untested-behaviour` exemption leaking into the other rules.
- Eval: real-PR scans on 4342, variant `s2` (candidate + new `tests.md`, old merge), Opus 5.5,
  k=4; promptfoo eval-38, 39, 50, 51 k=2 with both fixes.
- Result: 4342-cache 0/4 → 4/4 (`test-fidelity` on the 250 ms title vs 251 ms input), in the
  report body 4/4; promptfoo 8/8.
- Cost/latency impact: $7.63 → $7.09 for the 4 scans; p50 ≈ 155 s.
- Decision: keep. Measured on one PR only; the next full A/B checks the other seven.

## 2026-11-27 — Narrow implementation-mirror's observable-effect exception (not shipped)
- Change considered: count a call as the observable effect only when the double sits on a
  third-party client or transport, not on a repo-owned wrapper (notifier, mailer service).
- Why dropped before measuring: 4281-notify asserts the message an error code maps to, which
  is the outcome, through the repo's `useNotification`; it has the same shape as eval-55's
  known-good `publishCancelled` test on a repo-defined `Publisher` port, and the project had no
  test-scope rule against it at that SHA. The narrowing would flag good tests; the owner's
  deletion is a judgment the code does not carry. 4281-notify should move from recall to a
  borderline case in `gt.json`.

## 2026-11-28 — Full A/B of the final tests lens (both fixes + premise check)
- Change: `final` = HEAD (fix 1, fix 2) + the merge checking a scanner's "no tests at the base"
  claim with `git grep` on the target's exported names before rendering an `unwarranted-test`
  bullet. Baseline = the pre-lens plugin (`readability-tests`), same 32 saved cells.
- Hypothesis: the fixes keep the first A/B's recall gain, put the candidates in the report body
  and remove the held-out `mutation-gap` regression.
- Eval: 8 PRs × 4 trials, Opus 5.5, blind judges (`judge-final/`, `results-final.json`);
  4281-notify moved to excluded, 4115-bus excluded.
- Result (baseline → final):
  - human-evidence recall 0/28 → 15/28; analyst-only 0/28 → 14/28;
  - moved rules 11/20 → 15/20 (held-out 6/8 → 8/8; 4342-cache 3/4 → 4/4);
  - candidates placed correctly 1 → 16;
  - primary extras valid/invalid 82/27 → 111/13; calibration false positives 0 → 2 (4342 routes
    integration test called redundant, A-t3/A-t4).
  - Still missed by both: 4474-pfpn, 4342-problem, 4115-redund, 4268-mctrl, 4126-ceh.
- Defect found: the premise check let an e2e test that reaches the component through a page
  refute "untested at the base" (4126 compassMasterControl, cleared 3/4). Narrowed: only a unit
  or integration test importing the target refutes; an e2e reach is named as coverage to weigh.
  Merge-only re-run on the 4 final 4126 cells (`outm-f2/`): the spec reaches the report 2/4
  (was 0/4); the other two are a keeping-reason clearance and a scan that never raised it.
- Cost/latency impact: scans $69.88 → $75.39 (+8 %), median 149 s → 172 s (+15 %); f2 merges
  $2.79. Experiment total ≈ $78.
- Decision: keep. Next, if it recurs: `redundant-test` should not call an integration test
  redundant with a contract package's schema test (4342).

## 2026-11-28 — Ground truth: three borderline items out of recall
- Change: `gt.json` moves 4342-problem, 4474-pfpn and 4268-mctrl from recall to excluded. The
  lens's clearing reason holds in the code for each (`problem.unit.test.ts` pins the body
  literally; the public-network spec is the only wiring proof; `\:` routes are a router concern).
- Decision: data only, no rule change; recall now counts 11 items.

## 2026-11-28 — redundant-test calibration in the reverse direction (e2)
- Change: a higher-level test that pins what the lower one cannot see (caller status, route
  wiring, a guard in front) is layering, not redundancy.
- Hypothesis: removes the 4342 calibration false positives and the 4472 reader-L109 deletions.
- Eval: `final` vs `e2` on 4342, 4472, 4115, k=4, Opus 5.5, blind (`judge-e2/`). The first
  4115/4472 runs read a stale checkout path and were discarded (`out-badpath/`).
- Result (final → e2): calibration false positives 2 → 0 (4342); reader L109 "redundant"
  3/4 → 0/4 (4472); GT hits 11 + 2 candidates → 13; invalid extras 7 → 6; 4115-redund 0/4
  in both.
- Cost/latency impact: $27.86 → $25.52; median about −10 %.
- Decision: keep (`94405cc1`).

## 2026-11-28 — untested-behaviour out of scope: framework and caller-less guarantees (e3)
- Change: e2 + `untested-behaviour` no longer asks for a test of a framework-provided guarantee
  (validation pipe, decorator) or of a guarantee no caller uses yet.
- Eval: `final` vs `e3` on 4268, 4472, k=4, blind (`judge-e3/`).
- Result (final → e3): invalid extras 9 → 1; calibration false positives 1 → 0; GT hits
  10 + 6 candidates → 13 + 2; valid extras equal (53 → 52). On 4268 e3 judged 89–99 of ~98
  files in every trial, `final` 50–98.
- Cost/latency impact: $26.36 → $23.51; median time 4268 322 s → 436 s, 4472 240 s → 210 s.
- Decision: keep (`7a430425`). The fuller reads on 4268 make experiment 4 (sharding) the test
  of whether partial reading still happens.

## 2026-11-28 — Sharding the tests lens on a large diff (experiment 4)
- Change: harness only, no rule change. `run-shard.sh` splits the lens's sorted file list into 2
  contiguous slices, runs one Scanner per slice in parallel, joins the outputs and runs one merge.
- Hypothesis: on #4268 (~98 files) the unsharded lens skips files; slices of ~50 files are read
  in full and recall rises without more invalid extras.
- Eval: `e3` vs `e3-sh2` on 4268, k=4, Opus 5.5, blind (`judge-e3-sh2/`).
- Result (e3 → e3-sh2): files judged 89–99 of 98–99 → 96–99 of 99; GT 5 hits + 2 candidates +
  1 miss → 5 hits + 3 candidates; valid extras 39 → 70, invalid 0 → 3, unsure 3 → 9;
  calibration false positives 0 → 0. The extra volume is weak gaps promoted to primary
  (database-only scoping tests, the user-cleanup path) that e3 keeps as candidates; the three
  invalid extras are a missed existing test and two `implementation-mirror` flags the rule's
  calibration clears.
- Cost/latency impact: $4.23 → $5.96 per trial (+41 %); wall time about equal (321–375 s →
  291–367 s), because the merge adds 86–125 s after the parallel slices.
- Decision: do not adopt. After the checkout-path fix the unsharded lens already reads nearly
  every file, so sharding buys no recall and makes findings noisier at a higher cost. Revisit
  only on a diff well past 100 files where the unsharded header shows a large gap.

## 2026-11-28 — untested-behaviour: caller-less branches inside a live finding (e4)
- Failure: on #4268 the lens asks for tests of `member-permission.strategy.ts`'s `Update` branch,
  which no code reaches (no `can(Action.Update, <member>)` at the base or the head); the change
  rewrote it. 9 of 16 e3/e3-sh2 runs do it, always bundled with the live `Read` half of one
  finding. Related: 4472 `@RequireUserFlag` (no handler uses it) parked as a candidate 1/8 in
  e2 and e3; 4115 an `http-errors` cause no caller wraps, parked as a candidate in most e2 runs.
- Hypothesis: e3's "a guarantee no caller in the codebase uses yet" reads as new, unwired code
  and gives no check to run, so a rewritten branch with no caller passes, and the clearing never
  splits a finding with live and dead branches. Naming the `git grep` check (per branch value),
  covering rewritten code and splitting the finding moves dead-branch asks on 4268 from ~5/8 to
  ≤1/8 without losing GT hits or the live `Read` ask, and no new invalid extras on 4472.
- Change: the clearing reads "a guarantee no caller in the codebase reaches, new or rewritten —
  `git grep` for the call first (for a branch on an action or type, a call passing that value),
  and when one finding would cover live and caller-less branches, ask only for the live ones and
  name the rest in one `Not flagged` line".
- Eval: `e3` vs `e4` on 4268, 4472, k=4, Opus 5.5, blind (`judge-e4/`, headless judge with a
  per-run `deadBranchAsk` field; the e3 cells are the same runs `judge-e3` graded).
- Result (e3 → e4): dead-branch asks 4/8 → 1/8 (4268 2/4 → 0/4; three e4 runs send the
  `Update` branch to `simplicity` · `dead-code` or `Not flagged`); invalid extras 3 → 0; valid
  extras 50 → 53; calibration false positives 0 → 0. GT 13 hits + 2 candidates + 1 miss → 10 +
  5 + 1: the drop is all on 4472 (4472-uac twice a candidate, 4472-null missed once with a wrong
  "fed both sides" clearing). Neither run cites a caller, so neither traces to the change;
  `final` also parked 4472-uac as a candidate 2/4. 4268 e4-t3 judged 23 of 99 files, a
  partial-read relapse unrelated to the rule.
- Cost/latency impact: $23.51 → $23.67; 4268 median time 353 s → 298 s, 4472 195 s → 189 s.
- Decision: keep. Watch 4472-uac/-null placement in the next full A/B; if hits stay below e3,
  re-run 4472 at k=8 before blaming the clause.

## 2026-11-28 — Decision models (Jev, Gemini Decision) on tests-lens judgement (v1)
- Change: none in the plugin. `build-cases.mjs` turns the blind-judged tests-lens A/B outputs into two sets;
  `run.mjs` asks Jev 1.14.0 (TypeSafe) and gemini-decision-1 binary questions; `metrics.mjs` scores them.
- Hypothesis: a decision model can (A) drop invalid lens findings without losing GT hits, or (B) tell which test
  files should not exist as written.
- Eval:
  - A, filter: 369 findings (capped 3 per PR × path × rule × label from 1004), 85 invalid, 284 valid
    (56 GT hits). Labels come from the Claude blind judges and GT, not from the owner. Questions:
    claim_unsupported, unwarranted_ask, reviewer_accepts.
  - B, direct: 22 test files (10 remove-or-rewrite GT, 12 keep: calibration + existing-rule) + 5 borderline.
    Questions: should_exist, mirrors_implementation, change_warrants, business_names.
- Result A, AUC invalid vs valid [cluster-bootstrap 95 % CI]:
  - Jev: reviewer_accepts 0.71 [0.65, 0.80], unwarranted_ask 0.62, claim_unsupported 0.47.
  - Gemini: 0.67 [0.58, 0.75], 0.59, 0.59.
  - Jev's reviewer_accepts with a leave-one-PR-out threshold drops 13/85 invalid and 3 valid, with 0 GT or
    calibration losses. On the e2/e3 runs (the current lens) it drops only 2/22 invalid, plus 1 valid.
  - Gemini has no threshold that keeps every GT hit and drops anything out of sample (0/85, with 6 GT lost).
- Result B: AUC 0.60–0.70 for every question on both models. Both rate 4342-catalog, 4598-mig, 4598-ask and
  4126-cmc as tests that should exist. What makes those tests wrong lies outside the file: a higher-level test
  already covers them, the target has no test at the base, or a project rule says so. The input does not carry it.
- Cost/latency: API only; median 8.1 s (Jev) and 11.6 s (Gemini) per request; 4 concurrent.
- Decision: do not wire either model into the tests lens or merge. The lens with its git-grep premise check
  already does better than both. The one lever left is to give B the cross-file facts, but gathering them is the
  lens's own investigation.
- Follow-up v2-cross (B only): the input also carries the test files that name the target, at the base and
  after the change, by `git grep` on the target's file stem. AUC moved 0.60–0.70 → 0.61–0.74, within noise at
  n = 22. The grep often misses the reach that matters. 4342-catalog finds 0 tests, because the routes
  integration test reaches the catalog through the route and never names it. Decision unchanged.

## 2026-11-28 — Full A/B of the current tests lens (e4)
- Change: none; the rules at `6b66bf52` (final + e2 + e3 + e4) measured on all 8 PRs. `judge-brief.md` now
  names the plugin's own `tests.md` instead of the deleted `variants/candidate` copy.
- Eval: `baseline` vs `e4`, 8 PRs × k=4, Opus 5.5, blind, one judge per PR (`judge-full-e4/`,
  `results-full-e4.json`). The `final` row comes from its own blind run (`judge-final/`), so different
  judges graded it; scored only on the 16 items gt.json still scores.
- Result (baseline → final → e4):
  - GT hits + candidates: 11 + 1 → 28 + 16 → 32 + 18 of 64.
  - Calibration false positives: 0 → 2 → 0.
  - Extras: valid 78 → 111 → 109; invalid 30 → 13 → 20; unsure 24 → 34 → 16.
  - Gains: 4342-catalog 1 → 4/4, 4115-redund 0 → 2/4 (`obsolete-test`), 4126-blocks first hit.
  - Losses: 4598-mig 2 candidates → 0; 4598-ask 4 hits → 2 + 2 candidates; 4472-null 4 → 3.
- Invalid extras rose on 4115 (1 → 6) and 4126 (1 → 6). On 4126 the judge proved the `blocks.controller.ts:L135`
  mutant equivalent (`decideBatch` always answers every probe). Two causes are left: unreachable rethrow branches
  on 4115, and `unwarranted-test` candidates on a service already tested at the base (the excluded 4115-bus).
  Part of the rise is the new judge's stricter reading, because no rule from e2–e4 touches mutation-gap.
- Partial reads: 3 of 32 runs (4281 t3/t4 21 of 35, 4268 t3 23 of 99), all in the e4 runs.
- Cost/latency impact: $69.88 → $75.39 → $72.70 for 32 runs; median wall 149 s → 171.5 s → 163 s.
- Decision: keep e4 as the lens's state. Two candidates for the next mode:
  - partial reads (3/32);
  - `mutation-gap` on an equivalent or unreachable mutant (4126 L135 in 6 of 8 runs, the 4115 L83 rethrow).

## 2026-11-28 — mutation-gap: read the producer of the killing input (e5)
- Failure: the lens files `mutation-gap` on mutants no test can kill. #4126 `blocks.controller.ts:L135`
  (`decision?.allowed !== true`; `decideBatch` answers every probe, so `[]` never comes back) in 4/4 e4
  runs; #4115 the `repository.controller.ts:L83` rethrow (`findMany` calls a plain Octokit that never
  throws a `ConsoleHttpApiError`) in 2/4, once as mutation-gap, once as untested-behaviour.
- Hypothesis: the calibration lists "an equivalent mutant" but gives no check, so the lens never reads
  the code that produces the tested value. Naming the killing input and reading its producer one hop
  moves unkillable mutation-gap asks from 5/8 runs to ≤1/8 without losing GT hits.
- Change: before filing, name the input that would kill the mutant and read the code that produces it,
  one hop; when it can never yield that input, or the mutant leaves what the unit returns or throws
  unchanged, the mutant is equivalent: one `Not flagged` line. A mock that fakes the input does not
  make it live.
- Eval: `e4` vs `e5` on 4126, 4115, 4472 (regression guard: 4472-null is a mutation-gap GT item), k=4,
  Opus 5.5, blind (`judge-e5/`, one headless judge per PR grading both variants).
- Result (e4 → e5):
  - Unkillable mutation-gap asks: 5/8 runs → 0/8 (4126 L135 4/4 → 0/4, all four e5 runs clear it).
  - Unkillable asks under any rule: 8 → 3, the rest `untested-behaviour`.
  - Extras: valid 36 → 38, invalid 18 → 8, unsure 7 → 5. Calibration false positives 0 → 0.
  - GT 8 hits + 10 candidates + 10 misses → 6 + 9 + 13. 4126-blocks 1 → 0/4 and 4115-redund 2 → 1/4
    are outside the rule; 4472-null 3 → 2/4, both e5 misses never name the site (like e4-t2).
- Cost/latency impact: $27.42 → $27.45 for 12 scans; median wall unchanged. Judges $6.17.
- Decision: keep (`a601d5a7`). Next mode: `untested-behaviour` asks for branches the callee never
  reaches (4115 L80, the caller-less http-errors cause).

## 2026-11-28 — e5 regression check on 4472-null at k=8
- Question: does e5's one-hop producer check suppress the `mutation-gap` GT item 4472-null (3/4 → 2/4 at k=4)?
- Eval: `e4` vs `e5` on #4472, k=8 (t5–t8 new), Opus 5.5, one blind judge for all 16 runs
  (`blind-e5k8/`, `judge-e5k8/4472.json`, key `blind-key-e5k8.json`: A=e4, B=e5).
- Result (e4 → e5): 4472-null 6/8 → 5/8; 4472-uac 6 hits + 2 candidates in both; extras invalid 1 → 0;
  calibration false positives 0 → 1 (B-t7 asks to delete a `getForUser` case). Every null miss, in both
  variants, wrongly clears `parseFlagMap` as fully fed; none cites equivalence, so the misses are scanner
  reliability, not the e5 clause.
- Side finding: asks for a real-`Reflector` test of `RequireUserFlag` precedence, which no handler uses
  yet, appear 4× in e4 and 7× in e5 — the e4 caller-less clause still leaks on a decorator.
- Cost: 8 scans $15.6.
- Decision: e5 stays; no regression beyond noise on 4472-null.

## 2026-11-28 — Partial reads: every listed file's change is read before writing (pr1)
- Failure: on #4268 and #4281 the tests lens judged part of its files in 6 of 40 e4 runs (and 4/32
  final, 2/32 candidate; 0/32 baseline; never on the other six PRs). The runs end normally
  (`end_turn`, no denials, same turns on 4281, cheaper on 4268): the Scanner chooses to skim.
  Quotes: "The 14 new page and component `.vue` files … were only grepped for permission and
  guard decisions, not read in full" (4281 e4-t3); "Not judged (change not read): …
  `membership.dto.ts`, `membership.mapper.ts`, `membership.module.ts`" (4268 e4-t7). No
  transcripts (`--no-session-persistence`); localised from the lens outputs.
- Hypothesis: cr-scan defines "judged" and asks for an honest count but never asks to read every
  listed file, so a file the rules seem to leave nothing in is skimmed and N < M reads as
  allowed. Requiring every listed change to be read before writing moves partial runs from ~30 %
  to ≤ 1/16 on 4268/4281 without fewer GT hits or more invalid extras.
- Change: `skills/cr-scan/SKILL.md` Output: read the change of every file in `<files>` before
  writing, even one the rules seem to leave nothing in; a Grep match, a test title or the file list
  is not its change; `N` stays below `M` only for a file whose read failed.
- Eval: `e4` vs `pr1` on 4268, 4281, k=8 each (e4 t1–t4 reused, t5–t8 new), Opus 5.5, blind,
  headless judge per PR (`judge-pr1/`, key `blind-key-pr1.json`).
- Result (e4 → pr1): partial-read runs 5/16 → 0/16 (4268 3/8 → 0/8, 4281 2/8 → 0/8; Fisher
  one-sided p ≈ 0.02); GT 17 hits + 7 candidates + 0 misses → 18 + 3 + 3; extras valid/invalid/
  unsure 82/3/8 → 82/3/11; calibration false positives 0 → 0. The three misses are 4268-alr,
  cleared by the project's `organizationId` where-clause rule (tests lens history: 1 miss in 16);
  4281's sort sub-problem covered 4/8 → 7/8.
- Cost/latency impact: $49.23 → $56.26 for 32 runs (+14 %; 4268 $4.56 → $5.16 per run, about
  the cost of e4's full reads; 4281 $1.59 → $1.87); median wall 4268 366 s → 346 s, 4281 132 s →
  151 s. Judges $4.47.
- Decision: keep (`1dcac9b8`). Watch 4268-alr in the next full A/B; if misses stay ≥ 2/8,
  re-run at k=8 before touching the conventions clearing.

## 2026-11-28 — untested-behaviour: branches the producer never yields (e6)
- Failure: `untested-behaviour` asks for tests of branches no real input reaches because the callee
  never yields the value or error they test. #4115 the `repository.controller.ts:L80`/`L83` rethrow
  (`findMany` calls a plain Octokit that never throws a `ConsoleHttpApiError`) and the http-errors
  `cause` fallback no caller passes (a candidate 2/4 in e5); #4268 the caller-less `Update` branch
  and other caller-less inputs (4/4 e5 runs). e4's clause covers "no caller", not "the callee never
  yields that", and a search that found nothing still went to `CANDIDATES`.
- Hypothesis: extending e5's one-hop producer read to `untested-behaviour` and sending empty searches
  to `Not flagged` moves unreachable asks from 7/8 runs to ≤3/8 without losing 4268-inv.
- Change: after the caller-less clause: "likewise a branch on a value or error its producer never
  yields — read that producer one hop, as `mutation-gap` reads the killing input's. A search that
  finds no such caller or producer settles it: `Not flagged`, not `CANDIDATES`."
- Eval: `e5` vs `e6` on 4115, 4268 (regression guard: 4268-inv), k=4, Opus 5.5, blind (`judge-e6/`,
  one headless judge per PR, per-run `unkillableAsks`). Both variants predate the pr1 cr-scan fix.
- Result (e5 → e6):
  - Unreachable-branch asks: 7 (7/8 runs) → 3 (3/8); 4115 3 → 2, 4268 4 → 1 (p ≈ 0.06).
  - GT 6 hits + 1 candidate + 5 misses → 5 + 1 + 6; 4268-inv 4/4 → 4/4, 4115-redund 1 → 1/4,
    4268-alr 1 hit → 0 (implementation-mirror, outside the rule; splits within both variants).
  - Extras: valid 46 → 52, invalid 7 → 5, unsure 6 → 3. Calibration false positives 0 → 0.
  - Left: 4115 t3 asks for the L82 rethrow on a false "service now throws" premise (never read
    `findMany`); 4115 t4 files the http-errors cause as a `mutation-gap` candidate; 4268 t4 asks for
    a no-organization target every caller rules out.
- Cost/latency impact: $31.35 → $29.04 for 8 scans; median 4115 243 → 229 s, 4268 400 → 307 s.
  Judges $4.26. Partial reads on 4268 (e5 t3 25/99; e6 t2–t4 88, 49, 56 of ~99), the mode pr1
  fixes, blur that PR. Three 4268 cells were rerun after a 5h rate limit (`out-failed-e6/`).
- Decision: keep (`135dc011`). Next: the unreachable branch moving to another rule, and a premise
  taken from the diff's prose without reading the callee.

## 2026-11-28 — Full A/B of all fixes since e4 (`all` = e5 + e6 + pr1)
- Change under test: HEAD of `feat/cr-upgrade` (`tests.md` with e5 mutation-gap producer read and e6
  untested-behaviour producer read; `cr-scan` pr1 read-every-file) against e4, the last full A/B.
- Hypothesis: the three fixes measured on 2–3 PRs each add up without regressions: fewer invalid
  extras, unkillable asks and partial reads, GT recall at e4's level.
- Eval: `e4` (t1–t4) vs `all` on all 8 PRs, k=4, Opus 5.5, blind and paired: one judge subagent per PR
  graded both variants (`blind-all/`, key `blind-key-all.json`, `judge-all/`, summary
  `aggregate-pair.mjs`). 16 scored GT items, 64 run–item pairs per variant.
- Result (e4 → all):
  - Partial-read runs 5/32 → 0/32. Unkillable asks 13 → 8 (4126 L135 4 → 0; left: 4472 the
    caller-less `RequireUserFlag` class-precedence ask 4/4, 4281 millisecond `<=` 2 → 1, 4115 L83).
  - Extras valid 100 → 102, invalid 19 → 8, unsure 23 → 27.
  - Calibration false positives 0 → 2 (4472: two `redundant-test` asks to delete a `getForUser`
    case in `user-flags-admin.service.spec.ts`).
  - GT 32 hits + 18 candidates + 14 misses → 31 + 10 + 23. Gains: 4472-uac 2 → 4/4 hits, 4472-null
    3 → 4/4, 4115-redund 2 → 3/4, 4474-ctrl 1 → 2 hits. Losses: 4126-cx and 4126-cmc 4 → 2 and 4 → 1
    candidates (cleared: "the base's e2e page object already reaches" the component), 4342-cache
    4 → 2, 4342-catalog 4 → 2 (one miss clears the new budget test as moved code), 4268-alr 4 → 2
    (cleared by the project's multi-tenant `where` rule, as in pr1), 4598-listener 4 → 2 hits.
- Cost/latency impact: $72.70 → $80.63 for 32 scans (+11 %, the pr1 reads). Judges: 8 subagents.
- Decision: keep the fixes; precision and completeness moved as measured. The recall drop (misses
  14 → 23, concentrated in "should this test exist" items) is not attributed: no single fix's
  experiment showed it, and the losses sit on PRs those experiments did not run. Next: ablate pr1
  (e6 rules without the cr-scan change) on 4126 and 4342, where reading more files may supply the
  clearing premise (e2e reach, moved code).

## 2026-11-28 — Ablation: is pr1 (read every file) behind the recall drop?
- Hypothesis: reading every listed file hands the Scanner the premise it clears "should this test
  exist" items with (e2e reach, moved code), so e6 rules without the pr1 `cr-scan` change recover
  the 4126/4342 losses of the full `all` A/B.
- Eval: `e6` (HEAD `tests.md`, pre-pr1 `cr-scan`) vs `all` on 4126 and 4342, k=4, Opus 5.5, blind,
  one judge subagent per PR grading both (`blind-noread/`, key `blind-key-noread.json`,
  `judge-noread/`, with each miss/candidate's clearing reason and whether its fact is true).
- Result (e6 → all): no e6 run read fewer files either (40/40, 32/32: these PRs never skimmed).
  GT detected (hit or candidate) 10/24 → 10/24 (e6 2 hits + 8 candidates, all 5 + 5); invalid
  extras 1 → 0; calibration fp 1 → 0. Hypothesis refuted: pr1 is not the cause.
- What the clearings show: of ~25 clearing reasons the judges checked, 4 state a false fact (twice the
  Compass spec's target "had no tests" though a base e2e reached it; "only renamed" for split tests;
  a moved budget "still reached" by tests that never import it). The rest are true facts with the
  rule misapplied: the moved-code exemption used on a test the change adds ("That code was moved,
  so nothing more is asked of it"), which `untested-behaviour`'s calibration already excludes; a
  happy-path overlap cleared as layering; `rbac.md`'s "client checks are UX only" read as a reason
  to keep a component spec. So a merge step that re-checks clearing facts would recover ~4 of 14
  lost detections; a check of the exemption against the rule would address most of the rest.
- Cost: $15.10 for 8 scans; judges 2 subagents. 4342 judged by a second judge: `all` 4/8 hits
  there in both judgings, e4 8/8 in the full A/B, so the 4342 loss sits between e4 and e6 rules.
- Decision: keep pr1. Next (plan step 3): a merge-side re-check of `Not flagged` clearings of tests
  the change adds, against the cited rule's own exemption and the facts, measured on the held-out-2
  set.

## 2026-11-28 — Merge re-checks the lens's clearings of added tests (rc) — reverted
- Hypothesis: most lost "should this test exist" items are cleared in the lens's `Not flagged` on a
  false fact or a misapplied exemption (moved code on an added test). A merge-contract bullet that
  checks such a clearing's fact (`git grep` at base, the diff) and its exemption against the rule,
  and otherwise renders it as a report-only bullet, raises GT items reaching the report without
  more invalid bullets.
- Change (in `variants/rc` only, never in the plugin): `merge-contract.md` bullet "A test the change
  adds is not cleared on an unchecked reason".
- Eval: merge-only rerun on the 32 `all` scans (same lens output for both arms; control = the
  original `all` merge), 8 PRs k=4, blind paired report judges (`blind-rc/`, key
  `blind-key-rc.json`, `judge-rc/`, brief `judge-rc/brief.md`).
- Result (all → rc), 64 run–item pairs: GT in the report as a finding or a user call 38 → 40
  (findings 29 → 29, user calls 9 → 11); report-only differences valid 2 → 5, invalid 0 → 3, unsure
  0 → 5; calibration false positives 0 → 1 (4342: a redundant-test delete of the known-good route
  case). The targeted failure stayed: on 4342 neither arm re-opened the 250 ms budget test cleared
  as moved code. rc's gains came from re-reading candidates, not from refuting clearings (4126 t1
  overrode a true e2e-reach fact on its own reading of rule (a)); its losses are promotions of
  speculative candidates (4268 cleanup with a cascade it missed, 4342 calibration delete).
- Cost: $28.83 for 32 merges; 8 judge subagents.
- Decision: revert (not ported). Two more items reach the report at the price of three invalid
  bullets and a calibration delete, and the moved-code misreading it targeted is untouched. A
  second reader of the lens's clearings inherits the lens's reading of the rule. Merge-to-merge
  variance on identical lens output is itself visible (4598 t3, 4281 t1/t3), so single-PR deltas
  here are noise.

## 2026-11-29 — Held-out-2 set: `all` vs `e4` on 10 fresh PRs
- Purpose: a test split no tuning round has seen (plan step 2), to tell whether the dev-set recall
  drop of `all` (misses 14 → 23) is real, and to measure the two-run union (plan step 4).
- Set: `prs-h2.tsv`, `gt-h2.json` — 10 PRs (9 console-monorepo, 1 bizwave-ai/mailer) mined from the
  t0–t5 analysis, 22 scored items (6 recall, 16 existing-rule), 14 excluded, 16 calibration tests;
  each item verified in its checkout. GT total with the dev set: 38 scored items.
- Eval: `e4` vs `all`, k=4, Opus 5.5, 80 scans, blind, one judge subagent per PR grading both
  (`blind-h2/`, key `blind-key-h2.json`, `judge-h2/`, `agg-h2.mjs`). Labels are Claude judges, not
  validated against the owner yet (`judge-validation/sample.md` pending).
- Result (e4 → all), 88 run–item pairs each:
  - GT 30 hits + 14 candidates + 44 misses → 29 + 14 + 45; detected 50.0 % → 48.9 %. The dev-set drop
    does not replicate: on unseen PRs the two rule sets tie.
  - Extras valid 123 → 114, invalid 18 → 21, unsure 33 → 33; calibration fp 8 → 7; unkillable asks
    4 → 1; partial-read runs 2/40 → 0/40.
  - Capability gap, not reliability: 8 items are never detected by either variant (0/8 runs each):
    all 7 `test-structure` items (mailer ×5, 4169 cell-key layout, 4570 batch L166; both variants
    clear them, "the new specs keep setup, action and assertions apart") and 4491-invite (a stub of a
    guard path production never takes; no run reads `RoleGrantGuard.heldPermissions`). Without them
    detection is 44/56 → 43/56 (79 % → 77 %).
  - Two-run union (step 4), from these runs: detection 50.0 % → 57.6 % (e4), 48.9 % → 55.3 % (all),
    +7 points for ×2 cost — far below the dev-set estimate (+15), because the misses here are 0/k.
  - Calibration fp concentrate in "delete the wrong one" redundancy calls: 4169 (6/8 runs delete the
    owner-kept cache-key test instead of fixing its title), 4473 (the kept unit case deleted, the
    spec that should go kept), 4418 (the kept SLA helper spec).
- Cost: $158.07 for 80 scans ($79.23 all, $78.84 e4); prepares $8.91; 10 judge subagents.
- Decision: keep `all` (ties on recall, fewer unkillable asks and partial reads). Do not build the
  two-run union. Next modes, by size: `test-structure` 0/56 on review-applied items (check whether
  the moved rule fires less than it did in `readability-tests`: run `baseline` on mailer, 4169, 4570
  k=2); the redundancy direction (which of two overlapping tests to delete) on calibration tests.

## 2026-11-29 — bk1: book-derived edits to `tests.md` (rejected)

- Change (`variants/bk1.diff`, from Khorikov *Unit Testing* and Smart *BDD in Action*; plan
  `.ai/plans/tests-lens-book-rules.md`, batch A): A1 `test-structure` treats act → assert → act as a
  progression only when the next act needs costly-to-rebuild state; A2 `test-fidelity` flags
  assertions that may not run and tests with none; A3 `implementation-mirror` flags re-derived
  expected values, private access and test-only exports; A4 the mock clearing covers only boundaries
  other systems observe, never the app's own database or a read query's filter argument.
- Eval: `bk1` vs `all` on the 8 old-set PRs, k=4, Opus 5.5, 32 new scans against the existing
  `all-t1..4`, blind, one judge subagent per PR grading both (`blind-bk1/`, `blind-key-bk1.json`,
  `judge-bk1/`, `agg-rd.mjs bk1`). Claude judges; the 3-model panel agreed with the judge on 92 % of
  decided rows of the validation sample.
- Result (all → bk1), 64 run–item pairs each:
  - GT 31 hits + 10 candidates → 26 + 14; detected 41 → 40. Hits move to candidates.
  - Extras invalid 11 → 23, valid 97 → 86; calibration fp 2 → 3; redundancy invalid 4 → 8;
    unkillable asks 4 → 6. The new invalids spread over every rule (`test-fidelity` 0 → 3,
    `test-structure` 0 → 2, `mutation-gap` 1 → 3, `redundant-test` 2 → 4, `implementation-mirror`
    unsure 5 → 10), not over the edited bullets alone.
  - A4 reaches its target: 4598-mig 0/4 → 2/4, never caught by any earlier variant.
  - Losses: 4115-redund 3/4 → 0/4, 4126-blocks 2/4 → 0/4, 4342-catalog 2/4 → 0/4.
  - A1 is unmeasured here: the dev set has no `test-structure` GT item (they are all in held-out-2).
- Cost: $79.09 for 32 scans; 8 judge subagents.
- Decision: reject `bk1` as a whole. Four edits at once raise noise across the lens. Next, one edit
  per variant: A4 alone on the old set, and A1 alone as a diagnostic on mailer (`1`), 4169 and 4570.

## 2026-11-29 — rd / rd2: which of two overlapping tests `redundant-test` deletes

- Target: the calibration false positives where the lens deletes the owner-kept copy of an overlap
  (#4169, #4418, #4473 on held-out-2). Tuning on the old set, confirmation on held-out-3 (8 fresh
  PRs, `gt-h3.json`, `prs-h3.tsv`).
- `rd` (dev, 5 PRs k=4): calibration fp 2 → 6, redundancy invalid 4 → 9: it deletes the caller-side
  copy the owner keeps (4472 L102, 4342 routes). Rejected, not run on held-out-3.
- `rd2` (`variants/rd2.diff`): `redundant-test` only between tests of the same unit and entry
  point; overlap across units is never a finding; "same assertion", not "implied by". Drops the
  "keep the one closest to the boundary a user crosses" default.
  - Dev (4 PRs k=4): calibration fp 2 → 0, redundancy invalid 4 → 0, invalid extras 14 → 9,
    detected 22/32 → 18/32.
  - Held-out-3 (8 PRs k=3, `all` vs `rd2`, 48 scans, $64.10; judges graded on both rule texts,
    `judge-rules/rd2/`): detected 13 → 13 (hits 2 → 4, candidates 11 → 9); invalid extras 11 → 5;
    calibration fp 3 → 0 (all three on 4590); redundancy invalid 8 → 1; unkillable asks 5 → 3; cost
    $32.32 → $31.78.
  - Against it: 4654-ratelimited is an owner-deleted caller-vs-helper overlap (commit 7549039ba), so
    the absolute cross-unit clause would clear a deletion the owner made. No run of either variant
    caught it, so the numbers do not move.
- Decision (owner, 2026-11-29): keep `rd2`, now in `references/rules/tests.md`. The noise and
  calibration gain replicates on unseen PRs and detection ties there; the dev detection drop (−4 of
  32) did not replicate. 4654-ratelimited stays scored as owner evidence against the cross-unit
  clause. Still uncovered: fixing a misleading title instead of deleting the owner-kept test (#4169).
- GT, same day: the judges' rule text and the GT exclusions followed the old rule scope, which
  biases any variant that edits `tests.md`. Judges now grade against both rule texts under neutral
  names (`judge-h3-overrides.md`, `judge-rules/<name>/`). Re-grading bk1 that way moved 1 of 117
  verdicts. 4342-problem is scored (no test pinned the wire codes as literals; `altPaths` added to
  scoring), and 4598-mig accepts `test-fidelity`, narrowed to the prefix argument and call counts.
  With 4342-problem, bk1 detection is 42 vs 41 for `all`; the bk1 rejection stands.

## 2026-11-30 — a4 / a1: book changes A4 and A1 measured alone

Both against the existing `all` scans, blind, judged on both rule texts (`judge-rules/a4/`,
`judge-rules/a1/`) and the 2026-11-29 GT.

- `a4` (`variants/a4.diff`): the mock clearing covers only boundaries other systems observe
  (third-party writes, queues, mail); never the app's own DB/ORM or a read filter whose rows can
  be asserted; third-party reads stay cleared when their count or batching is the only evidence.
  Old set, 8 PRs k=4 (24 of the 32 scans re-run after a 5-hour limit), $81.52 vs $80.63.
  - Detected 41 → 51 of 68 (hits 31 → 31, candidates 10 → 20); invalid extras 14 → 18 (+3 on
    4115, untested-behaviour claims A4 does not touch); calibration fp 2 → 1; redundancy invalid
    4 → 3; unkillable asks 2 → 0.
  - The gain is all candidates: 4598 (+5: mig as a candidate in 4 of 4 runs, `all` clears it as a
    boundary call in 4 of 4; listener 4/4 vs 2/4), 4126 (+3), 4268 (+1 on alr). 4342-problem
    stays missed by every run of both.
- `a1` (`variants/a1.diff`): a multi-step test is a legitimate progression only when the next act
  needs the state just reached and that state is expensive to rebuild. Held-out-2 (spent; mailer
  `1`, #4169, #4570) k=4, $28.83 vs $29.14.
  - Detected 9 → 9 of 44 (hits 8 → 8); invalid extras 10 → 12; calibration fp 4 → 4.
  - 1-tokensview 0/4 → 3/4, but the four DB-backed structure items (1-adminapi, 1-confirm,
    1-ses, 1-queues) stay 0/8: A1's own "expensive to rebuild" clause clears them, and the owner
    fixed them anyway. 4570-batch and 4169-cellkey-structure stay 0/8.
- Decision (owner, 2026-11-30): a1 rejected as written; a next try drops the cost condition and
  keeps only "the next act needs the state just asserted". a4 goes to a held-out-3 confirmation
  (8 PRs k=3 against the existing `all` h3 scans) before it moves into `tests.md`.
- a4 on held-out-3 (24 scans, $33.15 vs $32.32; judged blind on both rule texts, `judge-a4-h3/`):
  detected 13 → 17 of 36 (hits 2 → 6, candidates 11 → 11); invalid extras 10 → 22; calibration fp
  3 → 4; redundancy invalid 6 → 7; unkillable asks 2 → 1. The detection gain replicates (4590 +3,
  4444, 4624, 4626, 4289), and so does the noise, now caused by A4 itself: 10 of the 12 extra
  invalid extras are `implementation-mirror` call-shape asks the old clearing used to stop, on
  4242 (polishing specs the owner deleted) and 4590 (the owner-kept tests). Decision (owner,
  2026-11-30): narrow and re-measure (a4n).

## 2026-11-30 — a4n: A4 narrowed to the cases that carried its gain

- Localisation (a4 judge files, both sets). Gains attributable to A4: 4598-mig (a third-party
  read's prefix argument is the only assertion of a test titled "lists only COMPASS teams") and
  4268-alr (only the Prisma `where` of a stubbed `findMany` is asserted). Noise: a4 invalid
  `implementation-mirror` extras 5 → 12 on held-out-3. 4242: call-shape fixes on specs the
  owner deleted, a mode `all` has too (5 there), amplified. 4590: call-shape asks on a
  third-party query builder the owner kept, which A4 had stopped clearing.
- Change (`variants/a4n.diff`, on `all`): the old third-party/network clearance stays whole.
  Two cases are no longer cleared, and only when the call's arguments are the test's only
  assertion: a call to the app's own DB client or ORM, and a third-party read's filter or prefix
  argument whose test title claims the filtered result. Also a calibration line: no
  `implementation-mirror` on a test the lens flags, or sends to candidates, as
  `unwarranted-test` / `redundant-test`.
- Hypothesis: a4n keeps a4's dev detection (51 of 68, vs 41 for `all`) within ±3 and brings
  invalid extras back to `all`'s level (14, a4 had 18), with invalid `implementation-mirror` at
  or below `all`'s.
- Measure: dev set, 8 PRs k=4, against the existing `all` scans, judged blind on both rule texts
  (`judge-rules/a4n/`). Held-out-3 has seen A4, so a confirmation needs a fresh batch.
- Result (32/32 scans, $79.74; 22 rerun after a 5-hour limit; `judge-a4n/`, `agg-rd.mjs a4n`).
  Same judge round, `all` vs `a4n`: detected 37 → 49 of 68 (hits 28 → 32, candidates 9 → 17),
  invalid extras 15 → 15, invalid `implementation-mirror` 1 → 1, calibration fp 2 → 1,
  redundancy invalid 6 → 4, unkillable asks 6 → 5, cost $80.63 → $79.74. Gains: 4598 (+6, mig
  hit 4/4 where `all` clears it 4/4), 4126 (+4), 4268 (+1); 4472 −2 hits (became candidates).
- Judge variance: the same `all` scans scored 41 detected / 14 invalid in the a4 round and
  37 / 15 here, so compare only within a round; ±4 detected is judge noise.
- Verdict: the hypothesis holds on dev (detection within ±3 of a4's 51, noise at `all`'s
  level). Dev showed little of a4's noise (18 vs 14), which came from held-out-3 (4242, 4590),
  so the noise fix is not yet shown where it mattered. One 4342 judge misreported the two rule
  texts as identical (they differ from L198); its grades may rest on one text. Decision: owner;
  confirmation needs a fresh batch of PRs.

### a4nh on held-out-4 (2026-12-01)

- Change: `head` (HEAD faf03e04 rules, rd2 promoted) vs `a4nh` (`head` + `variants/a4n.diff`).
- Hypothesis: a4n's dev gain carries to unseen PRs: detection at or above `head`, invalid
  `implementation-mirror` (extras + calibration fp) at or below `head`'s.
- Measure: held-out-4, 8 fresh console PRs (4245 4248 4669 4277 4607 4512 4182 4339), GT
  `gt-h4.json` frozen before any scan (17 scored items: 11 recall, 6 existing-rule; 20
  calibration), k=3, blind judges on both rule texts (`judge-rules/a4nh/`).
- Result (48/48 scans, $65.05 + $7.85 prepares; 10 t3 cells rerun after quota; `judge-a4nh-h4/`,
  `agg-rd.mjs a4nh-h4`). `head` vs `a4nh`: detected 32 → 30 of 51 (hits 18 → 20, candidates
  14 → 10), invalid extras 12 → 11, calibration fp 2 → 4, redundancy invalid 3 → 0, unkillable
  asks 1 → 0, cost $32.97 → $32.08. Invalid `implementation-mirror` (extras + calibration fp)
  1 → 6: 4669 (3 of 3 runs, asserting only the `prisma.organization.update` data on a test
  whose owner kept that assertion and asked for more like it; the "app's own DB client or ORM"
  clause), 4512 (2 of 3, a stubbed split on a kept case), 4248 (1).
- Verdict: the hypothesis fails. No detection gain on unseen PRs, and the noise a4n was meant
  to remove came back through its own ORM clause: on 4669 the owner treats the persisted write
  as the outcome. The 4598/4268 gains on dev rest on the same clause, so it does not separate
  the two. Judges on 4248 and 4277 misread the rule-text difference (one called them identical);
  the 4669 calibration fps are on text only `a4nh` carries, so they stand.
- Decision: do not promote a4n; `tests.md` stays at rd2. A4 is closed unless a new case shows
  call-argument-only tests the owner removed that the current clearance protects.

## 2026-12-10 — bb1 / gd1 / sm1: black-box tests over helper-test spam

- Source: a post arguing that agents unit-test every helper and that black-box tests through the
  entry point, with golden files, guard better
  (https://x.com/paoloanzn/status/2124559290468110347). The gaps: the (a) new-module exemption and
  rd2's cross-unit clause let helper specs through when an entry-point test already pins them; no
  rule read rewritten golden files; `style-mix` sent helpers out for a test of their own. Plan
  `.ai/plans/tests-lens-black-box.md`.
- Change: `variants/bb1.diff` (`unwarranted-test` (e), its calibration and a routing line in
  `redundant-test`), `variants/gd1.diff` (read protocol: *Rewritten expectations*, `HANDOFF` to
  `regressions`), `variants/sm1.diff` (`naming-module` · style-mix).
- Measure: new promptfoo evals 61 (recall) and 62 (calibration) on `cases/tests-black-box/`, plus
  54/55 as the existing gate, k=2, Opus 5.5, `scripts/run-evals.sh`. Baseline: HEAD rules on 61/62,
  k=2. Two checker selectors were too broad (a finding's evidence named the entry-point test; a
  handoff about the source file matched `orders-report`). Both were narrowed and all saved outputs
  re-graded.
- Result: `head` → bb1+gd1+sm1 (re-graded): eval-61 0/2 → 2/2 (the (e) finding 0/2 → 2/2, the
  golden handoff 1/2 → 2/2); eval-62 2/2 → 2/2; eval-54 2/2 and eval-55 2/2 on the new rules.
  Target cost $4.79 for the 8 new-rule runs.
- Not measured: real PRs. No GT batch exists for helper specs below an entry-point test, and
  `4654-ratelimited` is the only labelled owner deletion. The fixture shows the rule can fire, not
  that it stays quiet on owner-kept helper specs. sm1 has no eval: no `module` eval covers
  `style-mix`.
- Decision: owner. Next: a held-out batch with helper-spec deletions and keeps (plan step "V1 GT").
  Owner, 2026-12-12: gd1 and sm1 promoted (`tests.md` *Rewritten expectations*,
  `naming-module.md` style-mix); bb1 not (see the held-out-5 entry below).

## 2026-12-11 — bb1 on held-out-5 (real PRs)

- Measure: `tests-lens-ab` harness, held-out-5 (7 console-monorepo PRs: 4513 with the owner's
  helper-spec deletion as the one recall item, 6 PRs whose helper specs the owner kept as
  calibration), `head` vs `bb1`, k=3, trial-major, eval tokens. Blind judges on both rule texts
  (`judge-rules/bb1/`, Sonnet 5.5 subagents), `agg-rd.mjs bb1-h5`.
- Result (42/42 scans, $59.39 scans + $6.59 prepares): recall 0/3 → 0/3 (4513 missed by every
  run of both), calibration fp 0 → 0, valid extras 44 → 47, invalid extras 2 → 6, unsure 7 → 10,
  redundancy invalid 1 → 3, cost $29.68 → $29.71.
- Failure modes: on 4513 the (a) new-module calibration clears the helper spec before (e) is
  asked, and bb1 runs then clear (e) by counting importer *files* (two files of the same
  `audits/` module) as other modules. bb1's extra invalid items are (e)/`unwarranted-test`
  candidates on owner-kept helper specs (4762 ×2, 3882 ×1, 4547 ×1); none reached a primary
  finding.
- Cross-family judges (Collegium, omp, same brief): GPT-6.2 Astra 7/7 PRs, invalid extras
  head 1 → bb1 13 (unkillable 0 → 1); GLM-5.4 6/7 (4061 failed twice, unparsable final
  message), invalid 3 → 10. Without 4061 the Sonnet panel reads 1 → 5. Every panel: recall 0/3
  both, calibration fp 0 both. MiniMax M4: 7/7 failed at start (429, Token Plan rate limit).
  Directories `judge-bb1-h5-gpt/`, `judge-bb1-h5-glm/`.
- Verdict: bb1 does not confirm on real PRs. It stays quiet on kept specs as a primary rule, but
  finds nothing on the one real deletion and adds candidate noise. "Module" in (e) is read as
  "file".
- Decision (owner, 2026-12-11): (e) not promoted and removed from `tests.md`, the CHANGELOG, ADR
  0008 and eval-61's assertions. A retry would need a module definition the scanner
  can check (a directory or package boundary) and the (a) new-module exemption ordered after (e).

## 2026-12-12 — refactor-tests plan, step 0 (base rate)

- Data: 40 PRs from prs*.tsv (dev, h1–h5; PR "1" has no commits), `git diff base..sha` over test
  files in `wt/4513/.git`; survival checked against origin/main `836d072126`; extras
  from 184 judge JSON files. Raw hits: `step0-refactor-tests-hits.json`.
- V1 lv1 (slow-test cases varying only a pure input): 9 new e2e/integration/component files; none
  has such cases (4342 cases differ in status/cache/validation, 4570 in behaviour, 4569 is a
  component test). 0 instances.
- V2 wa1 (loose matcher on a known value): 269 added lines (objectContaining 116, toMatchObject
  106, expect.any 29, toBeTruthy 15, toBeDefined 3); 221 kept on main, 48 changed or file gone,
  almost all with a later feature change. One owner tightening (4268 lease `expect.any(String)` →
  `POD_ID`), which `test-fidelity` already flags (judges: ok ×7).
- V3 ra1 (read asserted beside outcomes): 101 added lines, 84 kept on main; the removed ones went
  with refactors (#4490, #4650, #4678). Where the read is the only assertion, `implementation-mirror`
  already flags it (4598 getContractTerms, judged valid).
- Verdict: no variant has a base rate of owner action. The owner keeps loose matchers and read
  assertions as house style, and the cases the owner did fix are caught by existing rules.
  Promoting V2 or V3 would flag what the owner keeps: the bb1 failure mode.
- Other owner (2026-12-12): another team's private repo (57 merged PRs with test changes). V2:
  622 loose-matcher lines merged, 599 still on main; of 721 such lines dropped inside a PR, none was
  replaced by `toEqual`/`toBe` on the same subject. V3: no read-call assertions (no mocked reads).
  Same verdict: no base rate of owner action.
- Decision: all three stop at step 0 (`.ai/plans/tests-lens-refactor-tests.md`); no rule change.

## 2026-12-18 — apply-decision on jev-1.16.0 and gemini-decision-2

- Change: `apply_decision` asks jev-1.16.0 (shared questions) and gemini-decision-2 (own wording, `variants.gemini`,
  eval version `gd4`); THRESHOLDS typesafe 0.175/0.75, gemini 0.25/0.125. Plan: `.ai/plans/apply-decision-cutoffs.md`.
- Hypothesis: the newer models decide better once each gets cutoffs on its own scale; v2 needs wording that stops it
  reading code outside the excerpt as an owner fact.
- Data: 191 dev + 282 holdout fixes in production scope (security, spec, boy-scout excluded), 32 negatives. Requests:
  2 × 514 Jev baseline, 2 × 209 Jev retest, 3 × 209 dev prompt arms, 305 gd4 holdout, 209 gd4 retest; 0 failed.
  Cost not recorded (responses carry no usage in run.mjs).
- Delta (LORO, ≤1 wrong out of sample): v1 23.0%, v2 17.1%, v2+gd4 28.8%, jev-1.14 18.0%, jev-1.16 36.4%. Holdout at
  dev-frozen cutoffs: v2+gd4 18.1% vs v1 12.8%, Δ +5.3 pp (CI 0.4–9.3), 0 wrong each. Jev rewordings jv1/jv2 within
  retest noise (AUC ±0.02).
- Caveats: the Gemini holdout was used twice (current wording, then gd4); two holdout negatives were read during error
  analysis (excluding them leaves Δ +5.4). Shipped cutoffs were picked on the pooled cases, so their 0 wrong of 32 is
  in-sample (up to 8.9% of declined fixes applied, one-sided 95%); out of sample Jev 1.16 at dev-frozen 0.25/0.65 applied
  1 declined fix on the holdout. The 18 holdout runs with a live model are censored (44 unlabelled auto-applies); without
  them: Gemini 26.1%, Jev 36.8%, 0 wrong of 28. Not yet checked on walk runs after 2026-12-18.
- Decision (owner, 2026-12-18): budget is ≤1 realized wrong per ~500; v2 replaces v1 for apply_decision only. After
  review: Gemini 0.25/0.125 (26.2%, margin 0.023 to the nearest declined fix, against 0.065/0.5 at 22.0% and 0.013);
  the margin stays under v1's median replay shift of 0.04, accepted until step 10 measures v2's. apply_decision always
  asks the measured models; typesafe_model sets only change_types.

## 2026-12-25 — change-types on jev-1.16.0 and gemini-decision-2

- Change: `change_types` pins jev-1.16.0 (wording jv1) and gemini-decision-2 (wording gd5) through
  `CHANGE_MODELS` and `CHANGE_VARIANTS`; `CONFIDENT` 0.6 for both (was 0.8); `typesafe_model` removed.
  Plan: `.ai/plans/change-types-models.md`.
- Hypothesis: the new models type files as well once each gets its own wording of `tooling` and
  `presentation_only` and a threshold from a pre-registered rule (lowest on 0.60–0.95 with no wrong exclusion and a
  0.05 margin to every negative).
- Data: 30 synthetic cases; dev replay of 24 past reviews (790 source files, 35 findings on answered files); holdout
  replay of 36 reviews (96 uncensored findings). Blind Fable + Opus labels on every removed pair (54 + 50 + 2
  file-types). Jev ×3 runs, Gemini once (deterministic). Cost not recorded.
- Delta (dev, weighted pairs right/wrong): Gemini v1 @0.60 71/107 → v2+gd5 @0.60 72/62; Jev 1.14 @0.60 65.33/39 →
  1.16+jv1 @0.60 68/12.67. 0 wrong exclusions everywhere. With the Gemini writer's 18 read files dropped: 68/40 vs 67/64.
- Holdout (scored once after both freezes): 0 wrong exclusions for all arms, margins v2 0.59, Jev 0.58; removed pairs
  v1 2823 → v2 456, Jev 1.14 1318.7 → 1.16 325.7 (no precision labels on the holdout). Upper bound at 0 wrong ≈ 3.1%, optimistic: the 96 findings are 79 distinct lens–file pairs. The old models also had 0 there.
- Caveats: the Gemini pass is by one pair on a file described to its writer; dev precision is in-sample to the rounds.
  Production hashes match the eval (dev 601/601, holdout 2807/2807).
- Decision (owner, 2026-12-24): precision bar instead of the raw pair count; wired both models.

## 2026-12-28 — Read coverage of large changes on Opus 5.6 (baseline, no change)

- Change: none. Baseline for bounded diff parts, `.ai/plans/cr-large-prs-stacks-memory.md` unit 0.
- Hypothesis: Opus 5.6 already receives at least 99% of its lines in every lens, so parts are not needed.
- Data: two real changes, one prepare each, k=2, 22 `cr-scan` runs through `code-review:scanner`. Code: 111 files,
  8,896 lines, mostly Terraform, 10 active lenses. Docs: 154 files, 13,450 lines, coherence alone. Received lines are
  counted from the transcripts (`evals/local/cr-large-changes/coverage.mjs`). Cost $94.21, prepares included.
- Result, code: mean unseen share per lens 67.7% in one review on Opus 5.5 (plugin 0.18.0) → 16.8% and 8.4%. Most of the
  rest is three files of state moves (2,643 lines) that scanners read condensed to `from -> to`. Without them 12 of 20 scans
  reach 99%; the other 8 miss 1.9–17.3%, seven of them in removed lines only.
- Result, docs: coherence misses 17.3% and 35.6% (45.7% in the earlier 5.6 review, plugin 0.18.0, measured over 7,038
  lines instead of 9,598). One scan reported `94 of 154` with the reason, the other `154 of 154`.
- Caveats: the old and new runs differ in model, plugin version and harness, so the gain is not the model's alone. The counter
  matches literal lines, so a condensed read counts as unseen. k=2, two repositories.
- Decision: hypothesis rejected; unit 2 builds the parts. The gap to close is removed lines and `N of N` over partial reads.

## 2026-12-28 — Bounded diff parts with receipts (unit 2)

- Change: `change_parts.mjs` cuts the change into parts of at most 24,000 bytes, `cr-scan` reads each part whole and
  lists its receipt, `check_coverage.mjs` measures. ADR 0011.
- Hypothesis: every lens receives at least 99% of its lines, no lens lists a receipt it never saw, and valid findings do not
  drop below the baseline above.
- Data: the two baseline changes, k=2, 22 `cr-scan` runs, same context directories with the parts added.
- Result, reading: 22 of 22 scans received 100% of their lines by transcript (baseline 64–98% on the scans with a gap), no
  invented receipt, `parts.json` never opened.
- Result, findings: one blind judge merged all findings of the four reviews and checked them in the code. Valid findings per
  review: code 36 and 42 → 36 and 36 of 47; documents 3 and 6 → 4 and 9 of 14. The four valid bugs in the code change were
  reported by both variants; one was a candidate in one of the reviews with parts. The one high documentation finding came only with parts, in both reviews.
- Cost: code $36.5 and $36.6 → $39.8 and $37.1; documents $7.55 and $9.67 → $11.06 and $12.47 (112 parts, about 160 turns).
- Caveats: k=2 and one LLM judge, so a drop of 6 valid code findings over two reviews is within the spread between two
  baseline reviews and still not ruled out. The scripts changed after the runs (review fixes); the
  document change still cuts into the same 112 parts, the code change into 27 instead of 29. The scans were not repeated.
- Decision: keep. Coverage is what the parts are for; whether full reading finds more stays open and is measured again in unit 3.

## 2026-12-28 — One scanner for all craft lenses (unit 3, not adopted)

- Change tested: one `cr-scan` run judges the craft lenses in turn (B) instead of one run per lens (A). The other lenses are
  the same in both arms and were not run. No plugin file changed: `cr-scan` already accepts a lens list.
- Hypothesis: B costs at least 20% less, loses at most one stable hit and adds at most 10% invalid findings.
- Data: three real changes, k=2, both arms on one plugin copy with the parts of unit 2. Small: 16 files, 341 changed lines.
  Medium: 64 files, 4,429 lines. Large: the code change of the baseline above, mostly Terraform, where `objects-patterns` is
  inactive, so four lenses. Its A scans are the ones unit 2 paid for.
- Scoring: 634 findings and candidates, shuffled and stripped of their origin in seven groups (by change, comments apart from
  the other lenses, the small change whole), then merged into issues and checked in the code by one
  LLM judge per group. A stable hit is a valid medium or high issue that both runs of an arm reported, as a finding or a
  candidate; a lost one is in neither run of the other arm. The bar was fixed before the first scan, the counting rules
  before the judge ran.

| Per review, mean of two | A | B |
|---|---|---|
| Craft cost, large / medium / small | $12.53 / $8.54 / $2.88 | $6.77 / $3.15 / $1.33 |
| Valid medium and high issues, large / medium / small | 46 / 20.5 / 1.5 | 42.5 / 18 / 0 |
| All valid issues, large / medium / small | 100 / 37.5 / 2.5 | 102.5 / 30.5 / 0 |
| Findings judged invalid, all reviews together | 1 of 282 | 1 of 275 |
| Findings judged debatable, all reviews together | 12 of 282 | 12 of 275 |

- Result: B costs 46–63% less on the craft lenses, about 15% of the whole large review. It read 100% of the lines in every
  lens. It lost 7 of A's 52 stable hits, against a bar of 1, and A lost 4 of B's 42.
- Latency: the craft lenses finished in 103 s and 85 s in A and 212 s and 216 s in B on the medium change, since B runs them
  one after another.
- Caveats: k=2 and LLM judges only. Two A reviews already miss 21 and 11 of each other's medium and high issues, so a bar of one
  lost hit is stricter than the noise allows, and the drop of 11% in those issues is not proven. The small change has only
  three valid issues. The merge was not run on either arm.
- Not run: one scanner per directory slice (the plan's third arm), and k=3. Both were cut to keep the spend near $80; it was $57,
  without the reused scans.
- Not answered: unit 2 left open whether full reading finds more. Both arms here read the same parts, so this run does not say.
- Decision: keep one scanner per lens in `/start-cr`. fd3 still gives a change of at most three judged files and
  two parts to one scanner for all lenses; that shortcut was not tested and stays.
