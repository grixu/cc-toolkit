# code-review: large changes, PR stacks, repeat reviews and memory

This plan makes `/start-cr` prove what it read, recognise a stack of pull requests, review only what
is new since the last run, remember findings the team rejected on purpose, and show what the
project's CI scanners found. Status: **approved 2026-12-27**, units 0–8 done, with unit 3
measured and not adopted. Each unit below lands as its own pull request, in the order given. Tick a step in the turn its change lands.

## What the evidence says

| Fact | Effect on the plan |
|---|---|
| 119 real reviews of 2,000+ lines: cut outputs explain about 3% of the lines a scanner never received. Scanners skipped the rest themselves (grep, `head`, unopened files) and still wrote `N of N`. | Raising a limit fixes the small part. Unit 2 also checks what was read. |
| Missed lines: 28.6% on Opus/Sonnet 5.5, 0.7% on 5.6. CLI version and repositories changed too, so the model is not proven to be the cause. | Regrouping scanners (unit 3) waits for a measurement on 5.6. |
| Splitting the `tests` lens's file list in two: +41% cost, the same 5 ground-truth hits, more noise (experiment 4, ~98 files). | No split by default. Unit 3 tests a different cut. |
| Inline limits: Bash ~30,000 characters, Read 25,000 tokens, one REPL output ~30,000 characters. | A part of the diff is at most 24,000 bytes, so it fits all three with line numbers added. |
| A plain MCP server can raise its limit to 500,000 characters. The docs do not say a mod tool can, and Codex has no mods. | No custom read tool. A script and files work on both hosts. |
| Probe: on layer B, `git blame` names a commit of layer A. After layer A is amended, git alone no longer sees A as a layer. | Unit 6 limits fixups to the layer and asks GitHub before git. |

The regrouping question was checked against `agent-design`: reads may fan out, one agent merges and
edits, and a split needs a baseline that fails for a reason the split fixes.

## Unit 0: preparation

- [x] Merge `origin/main` into `feat/cr-tweaks` (`/dev-kit:merge-in-head`). The branch is at 0.19.0,
  main at 0.20.0, and this plan was written against main.
- [x] Rerun two old reviews on 5.6, `k=2`, and count received lines per lens from the transcripts: a
  code change above 8,000 lines, and the 13,450-line docs change where `coherence` missed 46%, mostly
  removed text. This is the baseline for units 2 and 3. Agree the spend before the run.
  Result ($94.21, `experiment-log.md` 2026-12-28): code, 12 of 20 scans at 99% or more once three state-move
  files that scanners read condensed are left out, the other 8 miss 1.9–17.3%, nearly all removed lines;
  docs, `coherence` misses 17.3% and 35.6%, once while claiming `154 of 154`.
- [x] If both baselines already reach 99% for every lens, unit 2 ships only the line counts, the coverage
  check and the fd3 threshold. The parts wait until a run falls short.
  Not met, so unit 2 builds the parts.

## Unit 1: file types nobody owned (item 3)

- [x] `references/scope.md`: `.html`, `.svelte` and `.astro` become judged `source` files
  (`.astro` added: all 6 saved cases were already judged). They can carry scripts and unescaped output, so
  `security` and `correctness` must see them.
- [x] `.css`, with `.scss`, `.sass` and `.less`, also becomes `source`, but is left out of the `tests`,
  `objects-patterns` and `performance` lists, the way `.sh` is already left out of `performance`. No new
  file kind is needed. *Language applicability* clears the rules with no CSS counterpart.
- [x] Generated HTML is skipped: a `generator` meta tag, or a report or coverage directory.
- [x] Any other extension on neither list is skipped as `unlisted type`, goes to `coherence`, and is named
  in the `Tally`. The next gap then shows up instead of staying silent.
- [x] Before adding that fallback, check in saved `scope.json` files how unlisted code types are treated
  today. `.sql` is on neither list, while the text mentions both SQL rules and migrations as skipped
  files. A type that is judged today gets its own entry, so the fallback downgrades nothing. Result over
  1,135 saved scopes: `.sql` skipped 506 times and judged 8, `.prisma` skipped 283 of 283; both are now on
  the skip list by name.
- [x] Update `review-setup.md` (lens lists), `rules/performance.md`, `start-cr.md` and `CONTEXT.md`.
  `scanner-contract.md` and `cr-prepare` spell the lists out too, so they changed with them.
- [x] Eval: new eval-67 (`evals/scope-types/`, synthetic and committed) instead of extending eval-19, whose
  fixtures sit in the private R2 archive. eval-19 and eval-67 pass 3 of 3 on Opus 5.6.

## Unit 2: bounded reads with proof (item 1)

- [x] New `scripts/change_parts.mjs --context <dir>`, run by `/start-cr` Step 2b and `cr-prepare` after
  `scope.json` is written. It writes `parts/001.diff` and so on, each at most 24,000 bytes:
  - it covers every file some lens owns, including the docs and config that only `coherence`, `spec` and
    `hookify` read, with removed lines. Real `.env` files, lockfiles and generated output are never
    written to a part;
  - files with the same set of lenses are packed together, neighbours by path, so a lens reads few
    lines that are not its own;
  - a file is split only when it does not fit, between hunks first, then inside a hunk with a
    corrected `@@` header;
  - untracked files and named paths are rendered as added lines, so every mode reads the same way;
  - a single line above the limit is cut, and the file is reported as partial.
  - Changed: a change that fits one part stays one part whatever its lenses; lines over 1,800 characters
    are wrapped, since `Read` cuts them; lockfiles read only by `spec` and binaries are listed in
    `outside_parts`.
- [x] `scope.json` gains `added` and `removed` per file, and a `parts` list (number, files, lines).
  Changed: `scope.json` holds the part count and the part numbers per lens; files and lines sit in `parts.json`.
- [x] Each part ends with a random receipt code. The codes also sit in `parts.json` (planned as `receipts.json`), which scanners
  are told not to open. A scanner lists the codes it saw in its output.
- [x] `cr-scan`: read every part that holds one of your files, one part per call, never through `grep`
  or `head`. Reading whole files for context stays as it is.
- [x] New `scripts/check_coverage.mjs`, run before the merge: compares codes and replaces the
  self-reported `N of M` with measured files and lines. A lens below 100% is sent back once for the
  missing parts only; if it stays short, the `Tally` names it as partial. Changed: the scanner runs the
  check itself and closes its gap once, so `/start-cr`, fd3 and Codex need no second dispatch.
- [x] `Tally` gains `Lines: X of Y changed lines read by every lens that owns them`.
- [x] fd3 `implement-run.js`: the one-scanner shortcut now needs at most 3 files **and** at most 2 parts.
  `cr-prepare` returns the part count. Three files of 3,000 lines pass today.
- [x] `merge-contract.md` and `cr-merge`: the merge reads the same parts.
- [x] Tests: `node --test` for packing, hunk splitting, renames, deletions, untracked files and
  over-long lines; add the step to `code-review-scripts.yml`.
- [x] Eval: rerun both unit 0 cases. **Pass:** every lens receives at least 99% of its lines, `coherence` on
  the docs change included; no lens reports a code whose part its transcript never received; and
  ground-truth hits do not drop below the baseline. Result: 22 of 22 scans at 100% and no invented receipt.
  Hits are undecided: valid findings 78 → 72 on code and 9 → 13 on documents over two reviews each, too few
  runs to tell a drop from noise.

**Limit:** a receipt proves the end of a part reached the scanner, not that the model weighed it. A
scanner could also grep for the codes, which is why the eval compares them with transcripts.

## Unit 3: which scanner reads what (item 1, measured first)

Three arrangements on the same cases, all with unit 2 in place:

| Arm | Craft lenses (5) | Other lenses |
|---|---|---|
| A, today | one scanner each | one scanner each |
| B, lens groups | one scanner judges all five in turn | one scanner each |
| C, change slices × lens groups | one scanner per slice of the change, judging all five | one scanner each, never sliced |

The other lenses stay whole because their evidence crosses files: callers, counterparts, tests,
dependencies. `cr-scan` already accepts a lens list, so B needs no new mechanism.

- [x] Add slices to `scope.json` (whole parts, cut by directory) and `--slice <n>` to `cr-scan`.
  Skipped: only arm C needs them, and C was not run, to limit the spend.
- [x] Run A, B and C on 3 to 4 already labelled cases, `k=3`: one small, one medium, one above 8,000
  lines. Agree the spend before the run. (Changed: A and B only, 3 cases, `k=2`, $57.)
- [x] Adopt B or C only where it keeps every `security` and `correctness` hit, loses no more than one
  other ground-truth hit in total, adds at most 10% invalid findings, and costs at least 20% less.
  Otherwise keep A. Result: A stays. B cost 46–63% less on the craft lenses but lost 7 of 52 stable
  medium and high hits.
- [x] Record the result in `experiment-log.md`. If adopted, set the threshold in changed characters
  and write an ADR that amends 0001. (Recorded; not adopted, so no threshold and no ADR.)

Findings from one shared reader do not count as independent agreement; the `shared run` suffix
already carries that.

## Unit 4: review only what is new (item 4)

- [x] New `scripts/review_state.mjs` (`save`, `delta`, `narrow`). Store:
  `~/.cache/code-review/<repo>-<hash>/<branch>/`, under `$XDG_CACHE_HOME` when set, overridden by
  `CODE_REVIEW_STATE_DIR`. It keys the repository like `tester`, so worktrees share it; `--pr` uses
  `pr#<number>`. Directory mode 0700. (Changed: one file per branch, and no `open` or `prune`:
  nothing reads an older run.)
- [x] Each run saves its scope, report, findings with status, measured coverage, and one hash per file
  of that file's diff without line numbers. The hash survives a rebase or force-push and covers
  uncommitted work, where a commit id would not. (Changed: the report's text is not stored, only its
  open findings.)
- [x] `/start-cr` with an earlier run asks once: **only what changed since <date>** (recommended) or
  **everything**. `--since-last` and `--all` answer it in advance (not `--full`, too close to
  `--fullAuto`, which applies structural fixes). `cr-prepare` takes `--since-last`
  and never asks; fd3 does not pass it.
- [x] A file is new when its hash differs or a lens that owns it did not read it fully last time.
  Everything is reviewed again when the plugin's rules, the conventions, the standards, the spec or
  the base branch changed. (Changed: a new base alone does not start over; a file it affects has a new
  hash, and the question names both bases.)
- [x] Lenses receive the new files as `files` and the rest as `context_files`: evidence to read, not
  code to grade. `regressions` and `coherence` still search the whole repository, so a new commit that
  breaks an already reviewed file is caught.
- [x] The merge gives each earlier open finding a status: still open, fixed, or dismissed (dismissed comes with unit 5). Still-open
  ones stay in the report under their file, marked `(from <date>)`.
- [x] Finding identity, shared with unit 5: path, family, rule and the whitespace-normalised code at
  the site, never line numbers. The script proposes matches and the merge decides, because two
  runs may file one defect under different rules.
- [x] `Tally` gains `Incremental: 6 of 41 files new since <date>`.
- [x] Clean-up on every `save`: drop branches unused for 60 days. (Changed: no 20 runs, see above.)
- [x] Evals: (a) second run after one commit, with a planted defect in the new file and one in an
  unchanged caller; (b) the same after a rebase; (c) no change: lists open findings, starts no scanner.
  (One run each on a five-file fixture: a and b found both defects and kept the earlier findings, c
  started no scanner and cost $0.60 against about $4 for a review.)

## Unit 5: findings rejected on purpose (item 5)

One committed file per decision, in `.ai/code-review/dismissed/<slug>.md`. The option
`dismissals_dir` names another place; an unset or unreadable value falls back to the default.

```markdown
---
id: checkout-rate-duplication
family: simplicity
rule: over-complex
path: src/checkout/total.ts
anchor: "const rate = tier === 'gold' ? 0.1 : 0"
by: <git user.name>
date: 2026-12-27
review_after: 2027-06-25
---
The rate is repeated in three market files on purpose: the rates diverge in January.
```

- [x] **Recording.** After the apply phase, one question offers to dismiss findings that were left.
  Leaving a finding unselected is never a dismissal, and a reason is required. Nothing is recorded in
  an auto run or in reviewer mode. (Changed: the file name is the id, with no `id` field, and `code` holds a hash of
  the cited lines beside the readable `anchor`.)
- [x] **Applying, in the merge only.** Scanners never see dismissals, so detection stays unbiased and
  `conventions.md` keeps its ban on "do not raise" lists. A match goes to `Not flagged` with its id,
  so it counts in `D` of the `Reconciliation` line and the sum still closes. (Changed: `D` holds channel entries only, so
  a primary finding counts in `P` and an earlier one in `L`.) The `Tally` adds
  `Dismissed earlier: <n>`, so nothing disappears silently.
- [x] **What can be dismissed.** Never `security` or `spec`. In `correctness`, `regressions`,
  `coherence` and `assumptions`, only while the anchored code is unchanged. In the other families, also
  when the merge judges it the same point.
- [x] **Who can silence what.** Entries are read from the base commit, so a pull request cannot silence
  its own review. The one exception: an entry the user recorded through `/start-cr` on this branch,
  remembered in the unit 4 store, works in that user's local runs. (Changed: an entry renewed through
  `/code-review:dismissals` counts the same way.)
- [x] **Index.** New `scripts/dismissals.mjs` builds it on each run and hands the merge only the entries
  for files in scope. (Changed: also for a file outside the change that a lens cites.) It is not committed: a shared index file would conflict between branches.
- [x] **Clean-up.** An entry stops working when its file or anchored code is gone, its rule no longer
  exists, or `review_after` (180 days by default) has passed. The report names such entries in one line.
  New command `/code-review:dismissals` lists, renews and deletes them, deleting only on a yes. (Changed: outside the four strict families changed code does not stop an entry; the merge
  decides.)
- [x] Extend `.claude/rules/ai-directory.md` with the `code-review/` directory and its purpose.
- [x] Evals: a dismissed finding stays quiet; the same finding with changed code returns; a `security`
  entry and an entry added by the reviewed pull request have no effect. (One run each on a five-file fixture, all as
  expected; the `security` entry is covered by a script test. The dismiss question was not run in a live session.)

## Unit 6: know the layer (item 2)

- [x] A `stack` object in `scope.json`: layers below and above, their base commits, pull
  request numbers, and the source of the answer. Sources in order: `gh stack view --json`; open pull
  requests chained by base and head branch; local branches between trunk and `HEAD`.
  Changed: written by a new Node script, `stack_layers.mjs`, instead of `get_changes.py`, because new
  scripts are Node and share the git and `scope.json` helpers.
- [x] First check `gh stack view --json` on a stack with open pull requests. The probe had none, so pull
  request numbers in its output are unconfirmed; without them, take the numbers from `gh pr list`.
  Confirmed from the extension's source (`pr.number`), not on a live stack.
- [x] Local branches alone only justify the question, never a silent choice: a branch merged into this
  one looks the same as a layer, and an amended parent disappears.
- [x] `/start-cr` without `--base` or `--pr` asks: **this layer** (recommended) or **everything from trunk
  to here**, which is what it reviews today. Changed: no recommendation when only local branches name the layers. The option for the full stack, with the layers above, arrives
  with unit 7. `cr-prepare` records the stack and never asks.
- [x] For each file a later layer also changes, the merge reads it at the top of the stack. A finding
  already fixed there stays, as report-only with `fixed in <branch>`, because this layer can merge
  first. One whose lines are rewritten later is applied only with its own yes.
- [x] Fixup mode targets only commits of this layer. A line from a lower layer gets a normal commit.
- [x] Warn when a layer needs a rebase onto its parent (`needsRebase`).
  Changed: computed from the commits for every source, since only `gh stack` reports it.
- [x] Added: dismissals are read from the trunk in a stack, since the layer below is not merged either.
- [x] Evals: three-layer fixture with a defect fixed above, a file rewritten above, and an amended parent.

## Unit 7: `--stack`, one review of the whole stack (item 2)

- [x] Review trunk to top of the stack as one change in a detached worktree, with one set of scanners.
  Three layers reviewed separately would start up to three sets.
- [x] Assign each finding to the layer whose commit introduced the line. Group the report by layer, then
  by file.
- [x] Apply fixes only to the layer checked out. Fixes for other layers are listed with their branch,
  since editing them means rebasing everything above.
- [x] In reviewer mode, write one draft per pull request and post only after one yes.
- [x] Say in the report that a defect added in one layer and fixed in a later one is invisible here.
- [x] Evals: each planted defect lands under the right layer; no edit reaches another layer's branch.
  The fixture and its results are in the git-ignored `evals/local/`, like those of the other units.

## Unit 8: results of CI scanners (item 6)

- [x] New `scripts/ci_scanners.mjs`, run during preparation, never by a scanner agent. It acts only when
  a workflow file already names Gitleaks, zizmor or OSV-Scanner. It installs and runs nothing.
  Changed: it runs at the merge, once every scanner delivered, so no lens repeats a hit it was shown and
  CI has longer to finish (ADR 0015).
- [x] Sources in order: code scanning alerts for the pull request, then a SARIF artifact of the run on the
  exact head commit, then the job result alone. An older commit's result is reported as stale.
- [x] Before writing it, check the alert filters on a repository that has alerts. Today's token got
  403 on a public repository and 404 here, so the response is unverified. No access means
  `skipped: <tool> — <reason>`, never a failed review.
  Not confirmed live: no repository we could reach let us read alerts, so the filters follow GitHub's
  documentation and recorded answers. The artifact source was read live on a public repository.
- [x] Keep only tool, rule, severity, path and line. **Gitleaks results can contain the secret itself:**
  drop its message and snippet before anything is written or shown.
- [x] The report gets a `Static scanners` block, report-only and limited to changed files. A hit on the
  same code as a `security` finding confirms that finding.
- [x] The `/security-review` pointer drops dependencies only when OSV-Scanner results for this commit
  were read.
- [x] Tests with recorded SARIF per tool, one with a fake secret that must not appear in any output.

## In every unit

- [x] Changelog `[Unreleased]`, README, docs pages in English and Polish, `CONTEXT.md` terms. No version
  bump.
- [x] An ADR for units 2, 4, 5 and 6. ADRs 0011–0014; unit 8 got one too, 0015.
- [x] `codex/host.md`: how the step runs under Codex. `~/.cache` may be outside its writable area; then the
  state features are off, with one line saying so. Changed: reading the history still works there, only
  saving fails, and `CODE_REVIEW_STATE_DIR` can point at a writable directory.
- [x] New scripts are Node (`CLAUDE.md` prefers Bash, then Node). `get_changes.py` stays Python. Without
  `node`, the review falls back to today's behaviour and the `Tally` says coverage is unmeasured.
- [x] Check readers of `scope.json`: fd3 `implement-run.js` and `readScope` in `hooks/register.ts`.
- [x] Private repository, branch and pull request names stay out of git; cases go to R2.
- [x] `/verify` and the unit's evals pass before commit. Exception: unit 8's merge evals ran before its
  review fixes and were not repeated.

## Defaults chosen here, change any before approval

1. HTML and Svelte are judged in full, style sheets by every lens but `tests`, `objects-patterns` and
   `performance`. Any other unlisted type is skipped and named in the report.
2. `security` findings can never be dismissed permanently.
3. `--stack` fixes only the layer that is checked out.
4. Regrouping scanners ships only if it passes the unit 3 bar.
5. No custom read tool. Bounded files read with the normal tools do the same job and also work in Codex.
6. A dismissal expires after 180 days unless renewed.

## Not covered

- Test-first proof for each fix, a "could this be split" hint and a public API list, all proposed in
  the earlier research, are outside the six requests.
- Splitting a huge generated file that has no recognisable name or directory.
- GitLab and other hosts: stack detection falls back to local branches, scanner results are skipped.
- Two reviews of one branch at the same time: each writes its own run, and the later one counts as last.
