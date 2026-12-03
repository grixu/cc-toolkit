# Failure taxonomy — `tests` lens

Source: final A/B, 8 PRs × 4 trials, Opus 5.5, blind judges (`evals/local/tests-lens-ab/judge-final/`,
R2 `df4d3f1f…`). Counts are for the `final` variant; "both" means the pre-lens baseline fails too.

| Mode | Component | Count | Kind | Cases |
|---|---|---|---|---|
| Calls a test at another level redundant when it pins a boundary the other does not (caller boundary, route wiring) | `tests.md` · redundant-test calibration | 5 (2 on calibration tests) | precision | 4342 routes integration ×2, 4472 reader L109 ×2, 4115 ×1 |
| Asks a test for framework behaviour, a caller-less guarantee, or a branch on a value its producer never yields | `tests.md` · untested-behaviour scope | 3 final; e3 framework fixed; e4 dead branch 4/8 → 1/8; e6 unreachable asks 7 → 3 (partly fixed, `135dc011`) | precision | 4268 ValidationPipe ×2, 4472 `@RequireUserFlag`, 4268 `Update`, 4115 L82 rethrow (left) |
| Commented teardown read as an act/assert interleave | `tests.md` · test-structure calibration | 3 | precision | 4281 ×3 |
| Claims an assertion passes without the behaviour when the fixture rewrites per hop | scanner reasoning | 2 (both) | precision | 4474 page-fetch L64 |
| Mutation-gap on a mutant the callee's contract makes unreachable | `tests.md` · mutation-gap calibration | 1 (both, more in baseline); e4 5/8 runs on 4126+4115 → e5 0/8 (fixed, `a601d5a7`) | precision | 4126 `decision?.allowed`, 4115 L83 rethrow |
| Should-this-exist question raised in some trials only | scanner reliability | 4 items | reliability (some/k) | 4126-cmc 2/4, 4126-blocks 1/4, 4598-mig 2/4, 4342-catalog 1/4 |
| Sees a duplicate, files it under the wrong rule | rule choice | 1 item | capability (0/4) | 4115-redund (filed as test-fidelity) |
| Mixed phases in a fixture-heavy spec | test-structure | 1 item (both) | capability (0/8) | 4126-ceh |
| Lens reads part of a large change: the Scanner skims files its rules seem to leave nothing in | `cr-scan` SKILL · Output | 4 runs final; 6/40 e4 → pr1 0/16 (fixed, `1dcac9b8`) | coverage | 4268 "files judged 23 of 99", 4281 21 of 35 (`.vue` grepped) |
| Ground truth doubtful | eval | 3 items | eval | 4474-pfpn (judge: clearance true), 4342-problem (`problem.unit.test.ts` pins the wire literally; integration tests reuse it), 4268-mctrl (escaped `\:` routes are a router concern) |
