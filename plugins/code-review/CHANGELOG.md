# Changelog

All notable changes to the **code-review** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.21.0] - 2026-12-28

### Added

- `.html`, `.svelte` and `.astro` files are now judged by every lens, and style sheets (`.css`, `.scss`, `.sass`,
  `.less`) by every lens except tests, objects & patterns and performance. Generated HTML and
  everything a report tool wrote, such as a committed `coverage/` directory, is skipped.
- The change is cut into numbered parts that each fit one read, so a scanner no longer gets a diff whose middle the
  harness cut out. Each part ends with a receipt code the scanner copies into its output, and a scanner that missed a
  part reads it before it finishes.
- The report's `Tally` says how many changed lines every lens that owns them has read, measured from the receipts. A lens
  that missed lines is named as partial. This needs `node`; without it the review runs as before and says `not measured`.
- A second review of a branch can cover only what changed since the last one. `/code-review:start-cr` asks, or takes
  `--since-last` or `--all`. Findings the last review left open stay in the report until the code shows them fixed,
  and a rebase makes nothing new. `cr-prepare` takes `--since-last` too.
- A finding you leave on purpose can be dismissed: after the fixes, `/code-review:start-cr` asks for the finding and your
  reason, and writes one file per decision to `.ai/code-review/dismissed/` (option `dismissals_dir`). Later reviews list it
  under `Not flagged` and count it as `Dismissed earlier`. `security` and `spec` findings, and those of a project rule named
  after a secret, cannot be dismissed, a
  `correctness`, `regressions`, `coherence` or `assumptions` one returns when its code changes, and a pull request
  cannot silence its own review. `/code-review:dismissals` lists, renews and deletes the entries.
- On a branch cut from another branch that is not merged yet, `/code-review:start-cr` asks whether to review only this layer
  or everything from the trunk. The layers come from `gh stack`, else from open pull requests, else from local branches.
  A finding that a layer above already fixes is marked `(fixed in <branch>)` and left alone, and one whose lines a layer
  above rewrites is never fixed without your own yes. The `Tally` names the layer, and says when it is behind its parent.
  This needs `node`.
- `/code-review:start-cr --stack` reviews a whole stack at once, from the trunk to its top layer, and groups the findings by
  the layer that introduced them. It edits only the branch you have checked out and lists the fixes for the others. On someone
  else's stack it drafts one review for each pull request and posts them after one yes.
- When the project's GitHub workflows run Gitleaks, zizmor or OSV-Scanner, the report lists what they found in the changed files
  of the reviewed commit, under `Static scanners`. A hit on the same code as a `security` finding confirms it. The results come
  through `gh`, from code scanning alerts, else a SARIF artifact, else the outcome of the job. No message or snippet is kept, since
  Gitleaks can quote the secret. With OSV-Scanner results for this commit, the report stops pointing to `/security-review` for
  dependencies.

### Changed

- A renamed file is reviewed as the lines that changed. Before, a scanner saw the whole file as added.
- On a large change, one cut into more than 6 parts (about 2,000 lines), the merge no longer reads the whole diff before the
  findings arrive. It opens what each finding cites. On two real pull requests of 4,202 and 6,695 lines that reading filled
  the context and forced a compaction. With only the merge repeated without it, both kept every bug finding and cost 19%
  and 36% less (one run each). A second full review of the larger one needed no compaction and cost $25.19 instead of
  $30.10. Its scanners raised a different set of findings, so that run compares cost, not quality.
- `F files` in the `Tally` is always the number of judged files. Before, some reports counted only the files with a finding.
- A changed file of a type the plugin does not know is always skipped with the reason `unlisted type` and named in the
  report. Before, each review decided for itself. `.sql` and `.prisma` files are now on the skip list by name.

### Fixed

- A changed file with a non-ASCII name is reviewed. Before, git's escaped form of the path named no file.
- A file name that is not valid UTF-8 no longer risks stopping the review.

## [0.20.0] - 2026-12-27

### Changed

- `apply_decision` always asks `jev-1.16.0` and `gemini-decision-2`, with new thresholds picked on 473 recorded
  walk fixes. Gemini gets its own wording of the two
  questions. On the recorded fixes it applies more fixes without asking (Jev 31% → 36%, Gemini 20% → 26%) and none
  of the 32 the owner declined. That count is in-sample, since the thresholds were picked on the same fixes; it still
  allows up to 9% of declined fixes being applied (one-sided 95%).
- `change_types` always asks `jev-1.16.0` and `gemini-decision-2`, each with its own wording of the questions and
  a confidence threshold of 0.6 instead of 0.8. Replayed on past reviews and compared with the old models at the
  threshold the same rule picks for them, it wrongly takes fewer lens–file pairs (Gemini 107 → 62, Jev 39 → 13) and
  rightly takes as many or more (Gemini 71 → 72, Jev 65 → 68), as judged by two LLM labellers. These figures are
  in-sample: the wordings and threshold were picked on the same reviews, and Gemini's gain is one pair. On reviews held
  out until both were frozen, no file was taken from a lens that found something in it, for old and new models alike.
- **Breaking:** API keys come only from environment variables: `TYPESAFE_API_KEY`, and `GEMINI_DECISIONS_API_KEY` or
  `GEMINI_API_KEY`. A key stored in a plugin option stops working; set the variable instead.
- `decision_backend` `auto` no longer asks which backend to use when both keys are set, and the `Backend choice
  needed:` result is gone. `apply_decision` and `change_types` use Jev first: on walk fixes it answered 36.4%
  without a question against Gemini's 28.8% at one wrong, leaving one run out, and on change types on the dev set it
  removed 68 lens-file pairs rightly and 12.67 wrongly, Gemini 72 and 62. The tools' `backend` input still picks one
  for a single call.

### Removed

- The `typesafe_model` option: both decision tools pin the models their thresholds were measured on.
- **Breaking:** The `typesafe_api_key` and `gemini_api_key` options.

## [0.19.0] - 2026-12-25

### Added

- Auto mode for `/start-cr`. `--auto` applies the safe fixes without the menu and lists the rest;
  `--fullAuto` also applies the structural, security and correctness fixes the walk would ask about.
  Report-only findings are never applied. The plugin option `auto_apply` sets the level for every
  run, and a flag overrides it.
- The plugin option `commit_mode` sets the commit mode in advance, with or without auto mode, and
  the menu no longer asks for it. With a saved mode or in an auto run, a fix in a file that already
  had uncommitted changes is applied but left uncommitted.

## [0.18.0] - 2026-12-13

### Changed

- The `tests` lens checks every expected-output file the change rewrites (golden files,
  snapshots). A changed line that nothing in the change explains goes to `regressions` as a
  `HANDOFF`.
- `module` · style-mix extracts a helper for its own test only when it is a domain algorithm;
  otherwise the helper becomes a private method that the class's tests reach.

## [0.17.0] - 2026-12-09

### Added

- A fourteenth lens, `regressions`, that reads what the change removed and the unchanged callers
  of what it modified (ADR 0010). `dropped-behaviour` flags a guard, error status, accepted input,
  side effect or default the removed lines held and the new code drops; `caller-break` flags an
  unchanged call site the change now breaks, read one hop out by Grep. It runs unless every file
  was added.
- `correctness` · wrong-value: a computation or mapping that returns the wrong value, such as two
  inputs that collide, a regex that matches too much, or money in binary floats. The lens also judges
  a fix's siblings, and no longer clears a site because a config list or an existing pattern
  elsewhere looks the same.
- `performance` · unbounded-fanout: parallel calls sized by data against a rate-limited or pooled
  dependency with no concurrency cap. A cap on the request's item count clears it only when the
  burst stays within the dependency's stated limit.
- `simplicity` · dead-code also flags a production helper whose last caller the change removed,
  and the `tests` lens looks for test helpers a removed line was the last to call.

### Changed

- The merge clears a `correctness`, `regressions`, `security`, `coherence` or `assumptions`
  finding only on a quoted line that refutes it. One it can neither confirm nor refute stays in the
  report as a report-only bullet marked `(unconfirmed — …)` instead of going to `Not flagged`.
- Deleted files are part of the review. `get_changes.py` lists them with status `D` instead of
  dropping them, and `regressions`, `tests`, `coherence`, `security` and `spec` read their removed
  lines; every other lens leaves them out.

## [0.16.0] - 2026-12-03

### Added

- Change types: with a decision backend set, a decision model types each changed source file
  (frontend, backend, database, tooling, migration, presentation-only) through the new
  `change_types` tool, and `correctness`, `security`, `assumptions`, `performance` and
  `objects-patterns` skip the tooling, migration or presentation-only files their rules cannot
  judge. A lens left with no files does not run. Uncertain or failed answers skip nothing.
  `scope.json` records each file's `types` and a `change_types` summary, and the Tally a
  `Change types` clause. The eval behind the threshold is in `evals/change-types/`.

### Changed

- The `decision_backend` option is now titled **Decision backend** and also drives change types.

## [0.15.0] - 2026-12-01

### Added

- A thirteenth lens, `tests`, that asks whether a test should exist (ADR 0008). It runs when the
  change carries test or source files and owns the whole `tests` family: the moved
  `test-structure`, `test-fidelity` and `mutation-gap`, plus `unwarranted-test` (a new unit,
  integration or e2e test that guards nothing another test or level does not),
  `obsolete-test` (an existing test the change made pointless), `implementation-mirror`,
  `mechanism-name`, `redundant-test` and `untested-behaviour` (a security or contract
  guarantee, a rollback path or a spec criterion no test reaches). Critical, complex or
  doubtful cases go to the user as candidates
- An explicit test-scope rule in a conventions file (`CLAUDE.md`, `AGENTS.md`,
  `CONTRIBUTING.md`, `.claude/rules`) may raise `tests` · unwarranted-test; every other
  convention still only suppresses
- `coherence` sweeps from the code to the prose on every change: it Greps the repo's docs,
  ADRs, changesets, contracts and committed generated clients for every identifier the change
  adds, removes, renames or reformats, so a doc the change never touched that still names a
  removed method or path is reported
- `coherence` · missing-counterpart covers a behaviour change with no changeset in a repo that
  versions with Changesets
- `spec` · stale-spec: a spec line that still states what an approved departure (an ADR or the
  brief) replaced is reported, with the fix to update the spec
- A behavioural invariant a `CLAUDE.md` or `AGENTS.md` states about the code beside it, broken
  by the change, reaches the merge as a `coherence` candidate (ADR 0003 amended)
- A lens whose repo-wide search a hook refused says so in its header (`search blocked:`) and the
  Tally names it

### Changed

- The `readability & tests` lens is now `readability` (`references/rules/readability.md`) and no
  longer carries the `tests` family
- `tests` · test-structure never recommends `// given / when / then` labels; existing labels stay
  unless a convention or hookify rule forbids them
- `coherence` · doc-drift checks counts and exclusive claims ("eleven controllers", "the one
  route", "never fetches") against the whole registry or every call site, and checks the
  outcome a sentence states, not only its condition
- A coherence clearance cites the code line that makes the claim true; without one the claim
  becomes a candidate
- `coherence` never skips a sentence as "pre-existing prose" when it describes a unit the
  change touched: the sentence is traced to the code after the change
- A count or exclusive claim about the running system is no longer broken by a dev-only
  seeder, a test, a fixture or a one-off script
- `coherence` · contract-drift requires Grepping a committed `openapi.json`, generated
  `schema.ts` or SDK whenever the change touches what feeds it
- An acknowledgement clears drift only when it names the document to update; a report, ADR or
  plan the change adds is never history; a decision never makes a published contract true
- The merge keeps a `doc-drift` the change caused as a primary finding wherever the stale
  sentence sits, and a doc folded into a code finding keeps its `path:L` in that fix

### Fixed

- A lens reads the change of every file it was given before it writes: on a large change the
  `tests` lens used to skim pages, DTOs and modules it expected nothing from and judge only part
  of the change
- A lens's `files judged: N of M` header counts M from `scope.json`; it used to report 96, 98 or
  100 for a 99-file change

## [0.14.0] - 2026-11-30

### Added

- An omp review through Collegium, beside and independent of the Codex review: its own
  `omp_run` option (`always`, `never`, `ask`), `cr-prepare --omp`, `cr-scan --lens omp` and
  `omp.md`. It sends the change to the providers the Collegium config maps for omp. A finding
  both external reviews report counts as independent convergence.

### Changed

- The external-review contract is `references/external-review.md` (was `codex-review.md`) and
  covers both reviews. Each scanner writes the change to `<context>/<id>.diff` and the task tells
  the harness to read it, since omp's read-only run has no shell; Codex reads the same file.
- The Tally's `External review` clause names every delivered external review and every skipped
  one with its reason.

## [0.13.0] - 2026-11-29

### Changed

- The `spec` lens lists every met requirement with the code line that meets it, and the report
  shows them in a `Spec met` block, so the `Spec: R of T requirements met` count can be checked
- `/start-cr` offers a plan you approved earlier in the session to the `spec` lens, copied word for
  word when plan mode wrote no file, and counts Markdown under the project's `plansDirectory` as a
  plan; the lens reads a plan step by step, never taking a ticked checkbox as proof of the work

## [0.12.0] - 2026-11-25

### Added

- `comments` R13: a comment that excuses a shortcut ("hacky but works", "for simplicity we just",
  a `TODO` that only defers a proper fix) is reported as a report-only REWRITE naming the proper
  fix or the constraint to state
- `comments` R14: a comment that records a decision other code must follow moves into a new ADR,
  when the repository keeps an ADR directory; `/start-cr` writes the ADR on the walk's yes
- The comments rules open with a triage into tautology, stale, excuse and decision record
- ADR 0006 records what the lens took from Matt Pocock's comment taxonomy and what it left out

### Changed

- `comments` R9 also covers a stale comment: one naming code or an approach the file no longer has
- `comments` R6 keeps an open `TODO` only when it names an external, checkable trigger

## [0.11.0] - 2026-11-20

### Added

- Codex review through the collegium plugin: with collegium installed and Codex enabled in it, a
  review can add OpenAI Codex as an external reader beside the Claude lenses. The new
  `collegium_run` option (`always`, `never`, `ask`; `ask` by default and when unsaved) decides it,
  and under `ask` `/start-cr` asks once per review. It sends the change to OpenAI
- `references/codex-review.md`: when the Codex review runs, the task text and result schema
  handed to Codex, and how its answer, or its absence, is rendered into `codex.md`
- `cr-scan --lens codex` runs the Codex review in its own scanner, read-only in the checkout under
  review, waiting up to 60 minutes; `cr-prepare --codex` turns it on for a headless caller
- The merge reads `codex.md`: a delivered run adds `External review: codex` to the Tally and its
  findings merge like any lens's; a failed, timed-out or missing run reads `External review:
  skipped: codex — <reason>` and never stops the merge or opens the missing-lens menu. A review
  switched off adds nothing to the Tally. Codex stays outside `Lenses: L of A`
- The `code-review:scanner` agent and `/start-cr` may call the Collegium tools. Under the Codex
  CLI the Codex review is never offered
- ADR 0005 records the Codex external review

### Changed

- The private eval fixtures and the apply-decision set move between git and R2 through the repo-wide `pnpm eval:data`, pinned by `evals/eval-data.json` and `evals/apply-decision/eval-data.json`, in place of the two `data.mjs` scripts.

## [0.10.0] - 2026-11-17

### Added

- OpenAI Codex CLI support: a `.codex-plugin/plugin.json` manifest whose `skills` points at
  `codex/skills/`, so `codex plugin add code-review@cc-toolkit` installs the plugin from the same
  marketplace
- `codex/host.md` maps the Claude Code mechanics the command and skills rely on (plugin root,
  `$ARGUMENTS`, tool names, questions, sub-agent fan-out, the `.env` key-names-only rule, commits
  under the sandbox) to their Codex counterparts
- Codex adapter skills `start-cr`, `cr-prepare`, `cr-scan` and `cr-merge`: each loads
  `codex/host.md`, then follows the Claude Code body unchanged. All four run only when mentioned
  explicitly

## [0.9.0] - 2026-11-17

### Added

- `hooks/apply-decision.ts`: the two questions a decision model (Jev or Gemini Decision) answers for one review fix
  (does it need a fact the review lacks, is there another remedy that behaves differently), the builder of its input
  (the finding, its problem and proposed remedy, the code around the site, its diff hunk, the change's files and
  conventions, each field cut to a budget), and `walkDecision`, which turns the answers into `apply` or `ask` with
  per-backend thresholds. `hooks/decision.ts` and `hooks/providers/` are copies of the dev-kit adapters.
- The `apply_decision` mod tool and the **Walk decision backend** option (`off`, `auto`, `typesafe`, `gemini`;
  `off` by default): with a backend set, `/start-cr` asks the model about every structural-walk fix first and
  applies the ones it clears without a question. `security`, `spec` and boy-scout fixes are always asked.
- `evals/apply-decision/`: replays the owner's recorded structural-walk decisions through the model and scores
  automation against wrong auto-applies; the data stays in its ignored `local/` directory, with a copy in R2 that
  `data.mjs` pushes and pulls.

## [0.8.0] - 2026-11-17

### Added

- `hookify` lens, active only when the checkout keeps hookify rule files in its `.claude/`
  (`hookify.*.local.md` or `hookify.*.rule.md`) with an enabled `file` or `all` rule. It replays
  those rules over the diff hunk by hunk, the way hookify's hooks check each edit: `.local.md`
  overrides by `name` as at runtime, `bash`, `prompt` and `stop` rules and `~/.claude/` rules are
  left out, and a rule whose only condition is the file path is raised only when the added lines
  do what its message warns against. Like `standards`, the `hookify` family has no fixed rows: a
  finding's rule is the hookify rule's `name`, it quotes the rule's message, and its severity is
  `high` for `action: block` and `medium` otherwise. It replaces the hookify plugin's
  `review-changes` skill. The report's tally reads `Lenses: L of 12`. Eval-43 and eval-44 cover it
- ADR 0004 records the hookify lens: why the review moved out of the hookify plugin, the gate,
  severity by `action`, and its known edge cases

### Removed

- The standalone `comment-review` and `quality-review` skills. They judged the same rules files as
  the `comments` lens and the four craft lenses, so every lens now runs one way: through a Scanner,
  from `/code-review:start-cr` or the headless `cr-prepare` → `cr-scan` → `cr-merge` steps. The
  comment rules file now carries the deletion test and the KEEP-when-unsure default the skill held.

### Changed

- The comment, quality and standards eval tracks emulate the Scanner brief, like the other lens
  tracks, instead of triggering the removed skills. Assertions on the skills' report skeleton
  (Conventions / Headline lines, `###` file headers, the Tally line) are gone; eval-19 checks the
  scope classification through `/start-cr` Step 1 in path mode.

### Fixed

- `severity.md` showed the `standards` bullet with a bare `L<lines>`; it now carries `path:L<lines>`,
  the shape the Scanner contract requires, as the new `hookify` bullet does.

## [0.7.1] - 2026-11-16

### Changed

- shorter description in `plugin.json` and the marketplace listing, at most two sentences

## [0.7.0] - 2026-10-28

### Added

- `coherence` lens, always on: eight rules (`doc-drift`, `contract-drift`, `schema-drift`,
  `config-drift`, `sibling-asymmetry`, `missing-counterpart`, `incomplete-propagation`,
  `invariant-breach`) for two artifacts that describe the same thing differently, each finding
  quoting both sides. It reads every skipped file except lockfiles, generated output and real
  `.env*` files (templates such as `.env.example` stay; a real one is Grepped for key names only),
  and a change of documents, changesets or config data alone runs it as the only lens. An accepted ADR,
  `CONTEXT.md` or a decision document in the diff generates `invariant-breach` findings; other
  design notes yield candidates, and `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md` and
  `.claude/rules` stay suppress-only. Eval-34 and eval-35 cover it
- `assumptions` lens, always on: four rules (`dependency-semantics`, `platform-semantics`,
  `version-skew`, `mock-divergence`) for code that relies on library, runtime, CI or platform
  behaviour that does not hold, each finding pinning the locked version and citing the installed
  source or the dependency's own docs. Eval-36 and eval-37 cover it
- `tests` · mutation-gap (medium): a decision the change adds or modifies whose tests would still
  pass if it were inverted, shifted by one or deleted. Eval-38 and eval-39 cover it
- ADR 0003 records the two lenses, their overlap boundaries and the invariant authority bar

### Changed

- `correctness` carries the Code Auditor patterns as Flag conditions on its existing rules — an
  async callback in `forEach`, a fire-and-forget promise, an `allSettled` entry read without its
  status, `.find()` used as present, an unguarded `JSON.parse`, an unchecked HTTP status, a
  missing timeout, a retried non-idempotent call, a dropped error cause, `.sort()` on a parameter,
  a loose `==` — each with the look-alike that clears it; a pattern alone is never a finding.
  Eval-40 covers them
- the master severity table has 68 fixed rows across thirteen families, and the report's tally
  reads `Lenses: L of 11`
- the merge's dedup names one owner for each seam the new lenses share with `correctness`,
  `comments`, `spec`, `module`, `standards`, `security` and `tests`

### Fixed

- `spec` no longer receives real `.env*` files (every one but `.env.example`, `.env.sample`,
  `.env.template` and `.env.dist`), so a tracked `.env` is never read whole into its context; like
  `coherence`, it may only Grep one for key names and never quotes a value

## [0.6.0] - 2026-10-25

### Added

- `/start-cr` without `--pr`, on a branch that is someone else's open pull request (`gh pr view`
  on the branch, its author against `gh api user`), asks first and offers reviewer mode on that
  pull request as the recommended option, beside reviewing the local changes. Eval-31 covers it,
  with a `gh` stand-in that resolves the current branch's pull request
- Reviewer-mode draft comments end with a GitHub `suggestion` block when the fix only replaces the
  lines the comment spans and that replacement alone leaves the file correct; a fix that needs
  another line, hunk or file, restructures code, or leaves a choice between remedies stays in
  prose. Eval-27 checks both
- The reviewer-mode draft reads the review comments already on the pull request
  (`GET /repos/{owner}/{repo}/pulls/{pull_number}/comments`) and leaves out a finding one of them
  already raises on overlapping lines of the same file; the wrap-up names each left-out point once
  with who raised it. Eval-27's `gh` stand-in now serves two existing comments, one matching a
  finding and one on another finding's line about something else
- The reviewer-mode draft also leaves out a finding an outdated review comment (`line` null)
  already raises, when `git diff <original_commit_id> <head>` leaves the comment's
  `original_line` range untouched; a comment on lines the branch has since changed suppresses
  nothing, and neither does one whose `original_commit_id` stays missing after
  `git fetch origin <original_commit_id>` (a force-pushed or rebased PR). The wrap-up names such
  a point as raised on an earlier revision. Eval-27's PR #9 gains
  an earlier revision with one outdated comment of each kind

### Changed

- `/start-cr` with no arguments no longer asks Committed/Uncommitted/Both when every file on one
  side is a kind `scope.md` skips (Markdown, JSON, a lockfile…): it reviews the other side and
  names the skipped side's files once, in the `Tally`'s `Skipped:` clause. Evals 29–30 cover the
  all-skipped side and the control where both sides hold a judged file
- That shortcut does not apply while a spec is active (`--spec`, or a spec-shaped document on the
  skipped side), since the `spec` lens reviews skipped files; a spec accepted from the offer after
  the shortcut asks the scope question then. Eval-33 runs eval-29's checkout with `--spec`

### Fixed

- `/start-cr` runs the four craft lenses on the session's model again. The eval-5…9 A/B behind
  the Sonnet routing was confounded by a fixture defect (eval-9's real unused export); re-measured
  on the fixed fixtures (eval-5…9 and eval-21, three trials each, Opus 5.5 grader) the two models
  tie on quality, Sonnet 5.5 costs about 30% more, and it found the one real defect in the
  calibration fixtures 1 of 3 times against Opus's 3 of 3
- `/start-cr` adds the user's selection to the review file on disk, and marks it as fixes land,
  with `Edit` rather than a shell append or `sed -i`

## [0.5.0] - 2026-10-25

### Added

- A `correctness` lens, always active: wrong conditions, unhandled cases, off-by-one bounds,
  swallowed errors, races on shared state and broken call contracts, never graded `nit`. Its fixes
  walk structurally, and one that collides with a spec line or an existing test is report-only
- `/start-cr --pr <number>` reviews a GitHub pull request's head against its base, in a detached
  worktree when the checkout is elsewhere, without switching the user's checkout. On someone
  else's pull request it runs in reviewer mode: no apply phase, findings anchored to head-side
  diff hunks, an English draft labelled with Conventional Comments, and one question — post it as
  a single `COMMENT` review through `gh api`, or keep the draft
- `/start-cr` asks the commit mode together with the apply menu — each family committed as it
  lands with each security fix alone, fixups into the branch commits that introduced the lines,
  one commit, or none — and with `--pr` offers to push to the PR branch
- A `policy` file kind — access policies, RBAC manifests, `CODEOWNERS` and CI workflows — judged by
  the security lens alone for access widening and exposure
- `simplicity` · `verbose` (nit) for a single site longer than its idea, and `performance` ·
  `missing-index` for a new query on an unindexed column
- Three `medium` rows for findings that were graded `high` with nothing to drift or break:
  `simplicity` · `shallow-duplication` (near-identical test cases, a repeated one-line expression,
  a restated declaration), `simplicity` · `dead-code-surface` (an unused export or return field, a
  redundant fallback or conjunct) and `objects` · `exposed-representation` (a public mutable field
  or a getter exposing the layout). The master table grows from 52 to 55 rows
- `cr-merge` returns an `unowned` list — each `Not flagged` bullet that is a real problem with no
  rule — and a `security-review` line carrying the `Skipped` line's `/security-review` pointer, so
  a headless caller sees both without opening the report
- Evals 21–23: correctness recall with a HANDOFF-family check, `cr-prepare` on an all-skipped
  commit, and `--pr` scope resolution against a sandbox origin and a `gh` stand-in
- Eval-24: `--pr` on a pull request someone else authored resolves the same scope in reviewer
  mode; eval-23 now also checks the `gh` user lookup and its own-PR mode
- `cr-scan --lens a,b,c` judges a comma-separated list of lenses in one agent, one after another:
  each lens re-reads its own rules, writes its own `<lens>.md` exactly as a single-lens run would,
  and gets its own closing block in the listed order, an `error` block for a lens it could not
  complete. The caller trades lens isolation for one bootstrap instead of one per lens; eval-25
  runs the headless pipeline with one list-form `cr-scan`
- `cr-prepare --spec-focus "<codes>"`, with `--spec` only, records spec element codes and decision
  ids as `spec_focus` in `scope.json`. The `spec` and `correctness` lenses read those elements
  first and the rest of the spec only where they point or the diff reaches; the `spec` lens
  enumerates, counts and judges `scope-creep` against the focus
- A `scanner` agent (`code-review:scanner`) that runs `cr-scan` with only `Skill`, `Read`, `Grep`,
  `Glob`, `Bash` and `Write`, and without `CLAUDE.md`, so `conventions.md` is the one house style a
  lens judges by

### Changed

- `/start-cr` writes its scope, conventions and standards to a context directory and runs each
  lens as `code-review:scanner` with a two-line prompt invoking `cr-scan`, then merges the lens
  files. Its briefs had paraphrased the contract in every run, losing clauses, and cost 13–31k
  output tokens and up to three minutes before the last Scanner started
- `/start-cr` runs the four craft lenses (`readability-tests`, `naming-module`, `objects-patterns`,
  `simplicity-types`) on Sonnet; on eval-5…9, three repeats each, Sonnet 5.5 passed 13 of 15
  against Opus 5.5's 12 of 15 at 55% of the cost. The other five lenses keep the session's model
- Scanner findings carry their own `path:L<lines>`; every Scanner opens with a
  `files judged: N of M` header; KEEP verdicts are counted, not listed; a HANDOFF names one of the
  fixed families; suggested comment fixes obey every comment rule; `/start-cr` copies the contract
  into each brief instead of paraphrasing it
- The merge treats a lens that judged zero files as undelivered, re-files an invented HANDOFF
  family, gives duplication one owner per reach, re-checks comment fixes against R9, and
  `/start-cr` checks every grade against the severity table before it renders
- `simplicity` · `over-complex` now covers duplication only
- The merge keys duplication's owner on whether a copy is exported, so cross-file copies with no
  exported one are `over-complex`; a fix that imports a shared value from a repository, adapter or
  test helper is fixed before it is offered; a `magic-literal` constant a second module imports is
  structural; a comment rewrite of text a spec line quotes is report-only
- A suggested comment fix checks every claim it keeps, not only the clause it changed, and fits the
  file's print width; a name any fix proposes passes `intent-name` and `role-name` and reuses no
  exported name; a fix that is one move is one finding listing every site; a fix round's own
  comments are re-judged for R9 and width only, and a candidate a merge cleared is not raised again
- Lens calibration from run audits: R11 and the note-prefix preamble yield to a sanctioned
  convention; `magic-literal` clears test data and named config defaults; `ordering` is N/A for
  HCL; `canonical-helper` catches inline re-implementations and never loosens validation; a status
  enum switched once per behaviour is not `polymorphism`; `dead-code` leaves symbols the change's
  spec says a later step uses; security clears a candidate only on a mitigation it read; the spec
  lens leaves requirements another branch owns and departures already approved; a fix round's
  edits are never reversed
- Comments lens: a sanctioned note prefix is never a finding, but the text after it is judged by
  every rule and the project's own limits for that shape; a term the code or the spec uses is not
  an R9 contradiction; a tag that recurs across the repository is a project marker, never removed
- Readability lens: a `magic-literal` shared across modules lives in a module both sides may
  import, never a repository, adapter or test helper; bot-managed version pins are self-evident;
  a test title's mechanism clause a mock cannot check is `test-fidelity`; test helpers one position
  off are within `ordering`'s "roughly"; moving code is never an `openness` fix
- Naming lens: `intent-name` flags a name the code makes untrue, even one the change left in
  place, and clears pure consistency differences; a name or placement a spec may prescribe goes to
  `CANDIDATES`; `canonical-helper` compares what both helpers return too, never leaves the call
  repeated, and hands an overlapping class to `over-complex`
- Objects lens: an exported mutable collection a module enforces an invariant with is
  `leaky-collection`; a two-variant flag or union is a stable enum, cleared without a candidate
- Simplicity lens: a collapse keeps what every implementation of the same port receives;
  bot-synced copies are not duplication; a cast a missing type guard forces is `needless-cast`; a
  list entry an earlier filter removes is `dead-code`
- Security lens: a grant surviving a concurrent revoke goes to `correctness` · state-race;
  malformed input that only breaks the sender's own request is `correctness`, not
  `unvalidated-boundary`; intent comes only from the spec or the conventions note
- Performance lens: a loop that isolates each item's failure is sequential by contract, a
  candidate naming what a batch would lose; `blocking-in-async` covers synchronous calls with an
  async counterpart, not in-memory CPU work
- The spec lens receives the whole change — `policy` files and skipped files included — so a CI
  workflow or a manifest a spec describes is mapped; `cr-prepare` returns `ready` for an
  all-skipped change when a spec is active, with `spec` the only active lens
- Dockerfiles, Helm charts and compose files are named as `iac`, and `objects & patterns` is
  inactive when every file it would read is `iac`: both its families are N/A there
- The performance subset leaves out test-support helpers and `*.config.*` modules
- The spec offer considers Markdown only, prefers a SPEC over an ADR, looks at the base when
  the diff carries none, then in the primary worktree for a split or task file naming the branch; each structural fix gets its own yes; the approved list is ticked off
  before the wrap-up
- README rewritten for first-time readers: purpose and the difference from the bundled `/code-review`,
  requirements, namespaced `/code-review:` invocations, a sample report, the apply menu, scope and
  limits, and the `cr-*` skills marked as internal

### Fixed

- `/start-cr` points to the single-lens skills by their namespaced names, `/code-review:comment-review` and `/code-review:quality-review`.
- `cr-prepare` returns `empty`, not `ready`, when every changed file is skipped, and never hands an
  active lens an empty file list
- `cr-merge` writes its report to `cr-report.md`: Claude Code's `Write` tool refuses a sub-agent
  file named `REPORT*.md`. A failed report write returns `report: none (<reason>)` and never turns
  a finished merge into `status: error`
- The headless skills read their files with the `Read` tool, one call per file: a `cat` chain with
  an `echo =====` separator aborted under zsh in 59 of 70 scans of one run, and its joined output
  was truncated before the last rules
- The `Reconciliation` line counts every `Not flagged` entry: a new `L passed on` count holds the
  look-alikes, reasoned KEEPs and file-growth bullet that come from no channel, so `D + P + L`
  can match the block. A deduped primary finding is silent and no longer counted as dropped, and
  every channel entry cleared in `Not flagged` gets its own entry, since one shared entry cannot
  satisfy both sums
- Dedup re-grades the overlapping findings against the table before it picks the survivor, and
  keeps the one whose row grades highest: keeping the higher severity on a lower-graded rule was
  undone by the re-grade that follows
- Every `test-fidelity` fix is structural, and no fix that changes a signature, edits a second
  file or creates a module is Safe: runs routed test deletions three different ways and applied
  cross-file changes from the Safe bucket
- A `cr-scan` lens list marks each lens file's header with ` · shared run: <list>`, and the merge
  no longer counts agreement between lenses from one shared run as convergence
- A lens that judged only part of its files (`files judged: K of M`, `K < M`) is named with its
  count in the `Tally` and in `cr-merge`'s `lenses:` line instead of passing as a full lens
- The Scanner contract covers a review of named paths: with `diff_args` `none` a Scanner reads each
  file whole and every finding is primary, where it was told only how to read a diff
- A fix that adds an import is never Safe, and its new edge is held to the `module` rules before
  it is offered: review fixes that imported from a test helper produced most of the next delta
  review's findings

## [0.4.0] - 2026-10-03

### Added

- Headless skills for workflow callers — `cr-prepare` (scope, conventions, standards and the
  active lens set, written to a context directory), `cr-scan` (one lens) and `cr-merge` (one
  report, every finding returned with its fix-risk class). Model-only, they ask nothing and edit
  nothing in the checkout, and an empty change or a missing lens returns a status, never a clean
  review
- `get_changes.py -C <checkout>` reviews another checkout without changing directory
- Eval-20 runs the headless pipeline against a git sandbox

### Changed

- Author metadata now reads `Mateusz Gostański <mg@grixu.dev>` in `plugin.json` and the marketplace entry.
- Step 3 spells out that waiting for the Scanners means ending the turn: no `sleep`, `ListAgents`
  polling, transcript `stat`s, placeholder calls or `Monitor`/`until` loops, and never `TaskStop`
  on a Scanner — elapsed time is not a state the Orchestrator can observe
- The conventions note is one byte-identical, suppress-only text in every brief, with each rule
  quoted verbatim from its file: no per-Lens threat hypotheses, no "do not raise" lists, no
  paraphrases
- A Scanner dispatches no agent of its own, waits in no background, and its final message is its
  whole output; a `<result>` presented as an amendment or a partial list counts as truncated and
  the Lens is re-dispatched
- The unavailable-lens question offers exactly proceed-without-it or abort — reviewing that lens
  inline is not an option on it
- Step 3 states what to do where the `Agent` tool is absent (inside another agent or a workflow
  step): say so up front and hand the caller the choice, never discover it halfway and report a
  single pass as an eight-lens review
- Scanner search is described tool-neutrally (`Grep`, or `git grep` where sub-agents have no
  `Grep` tool)
- Step 4 now judges the fix as well as the finding — behaviour preserved, no contradiction with
  another fix, no new smell — and re-routes a fix that fails any of the three to the structural
  walk (with the behaviour change named) or to report-only
- Boy-scout extras are sorted by risk: a structural or `security` boy-scout fix walks one at a
  time instead of riding the batch; a `Not flagged` item reaches the menu only as its own named
  option; and the slot order puts `security`, then verified rule-less correctness problems, ahead
  of boy-scout extras
- The `Reconciliation` line gained a `P primary dropped` term and each of its counts now names
  the rendered block it is checked against (`C` against `Boy-scout`, `D + P` against `Not
  flagged`); `Not flagged` entries stay countable so the check can be verified from the report
- Apply-phase discipline: edits go through the `Edit` tool (no `sed`/heredoc rewrites), a
  formatter runs only on the files the review edited, an approved fix that cannot be applied as
  approved goes back to the user instead of being substituted, and the wrap-up lists every fix
  skipped, substituted or extended
- The rendered report and the user's selection are written to the session scratchpad before the
  apply walk, so a compaction mid-walk no longer costs the approved list
- A confirmed exposure that no rule names still leads the report from its own `Not flagged`
  bullet

- `get_changes.py` reports an `alternate` base when the resolved one saw no committed
  change and another (`origin/main`, …) holds commits — a branch pushed to its own remote
  counterpart no longer reads as "nothing to review"; `start-cr`, `comment-review` and
  `quality-review` offer the re-run instead of stopping
- A `security` scanner's `CANDIDATES` block is a heading with bullets, never a fenced code block
- Scope: `.mjs`/`.cjs`/`.mts`/`.cts` are reviewed as source, a directory whose name
  contains `e2e` (or ends in `-tests`) classifies as `test`, `.txt` is skipped, and a CI
  workflow file is skipped with a sentence naming its triggers, permissions and secret
  handling as `/security-review` territory
- The "substance of the change" sentence now covers a docs, spec/ADR or release-notes
  branch, not only a dependency manifest
- When no `--spec` was passed and the diff carries a spec-shaped file (`specs/`,
  `docs/adr/`, `tasks/`, `*SPEC*.md`, …), `start-cr` offers to review the change against
  it instead of silently leaving the `spec` lens off
- `comments` · R4 resolves a spec-id-shaped token against the code before stripping it — a
  token bound to an identifier or a string literal is a code value, not a document pointer,
  and the verdict line says which of the two it was
- `Not flagged` is required whenever a look-alike was cleared, and a clean file is the case
  that needs it most: without the line a reader cannot tell a review that cleared candidates
  from one that never looked

### Added

- `security` · **`iac-exposure`** (high) — infrastructure code that materializes a secret into
  state or an unmarked output, or grants trust wider than the identity it names (an OIDC
  condition matching beyond the intended workflow, a wildcard principal, anonymous access)
- `security` · **`access-widening`** (high) — a change that relaxes an authorization boundary
  that existed: a weaker permission, a removed guard, a dropped owner predicate, a widened
  allowlist
- `missing-access-check` calibration now routes a test that would stay green if the guard
  regressed to `tests` · test-fidelity, instead of grading a test gap as a security high
- Evals — a unified-diff scanner track plus four scenarios covering the defects this round
  fixed: `iac-exposure` recall, `access-widening` on a diff, a guard whose weak tests must route
  to `tests` · test-fidelity rather than a security high, and scope classification over a mixed
  tree (`.mjs`/`.cjs`, an `e2e` directory, `.txt`, a CI workflow)

## [0.3.0] - 2026-09-02

### Added

- **`security` lens** (always on) — `secret-in-source`, `injection-sink`,
  `missing-access-check`, `unvalidated-boundary`, `insecure-setting`; a finding names both
  source and sink `path:line`, a pattern alone never is one, and it never grades `nit`.
- **`performance` lens** (only when executable source is in scope; not tests, not IaC,
  not `.sh`) — `n-plus-one`, `unbounded-fetch`, `blocking-in-async`, `wasted-render`; every
  finding names the multiplier, the call, the missing bound, and the batch/limit API.
- **`spec` lens** and the **`--spec <path>`** argument (local file only) —
  `missing-requirement`, `wrong-implementation`, `partial-requirement`, `scope-creep`;
  every finding quotes the spec line, requirements met are one prose count line.
- **Active lens set** — `/start-cr` Step 2b resolves which of the eight lenses run (6 to 8),
  dispatches and collects exactly N, and the tally carries `Lenses: L of 8` with every
  skipped lens and its reason.
- **Coding standards files** — `CODING_STANDARDS.md` + `CODING_STANDARDS.local.md` at the
  repo root, LAYER semantics (`.local` wins per statement), read by every Scanner and both
  skills; an explicit quotable rule generates a `standards` finding graded by its keyword
  (MUST / MUST NOT / NEVER / ALWAYS → high, SHOULD → medium, MAY / prefer / consider →
  nit, no keyword → medium), formatting rules skipped when a linter or
  formatter config exists, a tracked `.local` noted on the `Conventions` line.
- **Ten rules folded into existing lenses** — `module` · `dependency-direction`,
  `misplaced-logic`, `canonical-helper`, `pass-through` (absorbing middle-man and needless
  indirection); `objects` · `feature-envy`, `data-clump`, `message-chain`; flag bullets on
  `composed-method` (foreign-concern conditional), `intent-name` (a name that reveals
  nothing), and `dead-code` (speculative generality).
- **One-hop cross-file protocol** for naming & module — Grep the importers and imports
  of each changed module, open matched lines only, no transitive crawl.
- **File kinds** (`source` / `test` / `iac`) in `references/scope.md`, with the mechanical
  test-file globs that also tighten comments R11.
- **Orchestrator file-growth check** — a file the change grows past ~1000 lines with no
  decomposition gets its own `Not flagged` bullet.
- **ADR 0002** — the active lens set and standards decision, amending 0001's "exactly five".
- **Evals** — scanner-track prompts for the three lenses without a skill, a standards
  track, and recall/calibration fixtures for security, performance, spec, standards, and
  the folded rules (eval-8 … eval-15); the quality-track prompt names the skill explicitly
  and asks for a report-only run.

### Changed

- **Report** — eleven families, 42 fixed rows; within a file `security` high leads, then
  R9, high, medium, nit; a confirmed `security` finding is the headline over any craft
  finding, and a `spec` MISSING/WRONG forbids the clean headline and the collapsed report.
- **Apply menu** — security, performance, and the new `module`/`objects` rules go to the
  structural walk (never Safe fixes for security; secret rotation is the user's step);
  `spec` is report-only except a verified `wrong-implementation` with a one-edit fix.
- **`objects` · `lazy-init`** hands anything beyond the eager-expensive value to
  `performance` instead of declaring performance out of scope.
- **`references/scope.md`** — language applicability widens from family to family-or-rule;
  a skipped `.env`/manifest/lockfile is stated as not secret/dependency-scanned, pointing
  to `/security-review`; the convention precedence order includes the standards pair.
- **Standalone skills** — `quality-review` gains the folded rules, the one-hop protocol,
  and the standards pair; `comment-review` gains the standards pair. Neither gains
  security, performance, or spec.
- **README** — eight lenses, the `--spec` usage, a Coding standards section, and the scope
  disclaimer rewritten: a craft review plus a narrow security lens and diff-level
  performance hypotheses, not a dependency, config, or data-flow audit.
- **`plugin.json` / `marketplace.json`** — description and keywords cover the new lenses
  and coding standards.

### Fixed

- **One finding shape everywhere** — the report skeletons and worked examples in
  `/start-cr` and `quality-review` now render `` `family` · rule · severity · L<lines> ``
  with the dot, matching the Scanner return contract, `severity.md`, and the rules files;
  before, the skeleton dropped the dot between rule and severity.

## [0.2.1] - 2026-07-30

### Fixed

- **The apply menu no longer gets stranded behind the end of a turn.** In a real run
  the Orchestrator rendered the whole Step 5 report and ended its turn (`end_turn`,
  14k output tokens) without the Step 6 `AskUserQuestion`, so the review sat idle with
  its findings unactionable until the user prodded it — and the report then cost a
  second full render to come back on screen. Step 5's closure cues (`closes with
  Tally`, `the skeleton is the whole report`) bounded the report's shape and read as
  permission to stop; nothing said the menu belongs in the same turn. Step 5, Step 6,
  and the `<report_shape_reminder>` now say so, with parity in `quality-review`
  (Step 4) and `comment-review` (Step 5).

## [0.2.0] - 2026-07-27

Prompt-surface pass against the published guidance for Claude Opus 5, the general
prompting best practices, and the Skill authoring best practices.

### Added

- **`CANDIDATES` channel** — a Scanner now reports a site it confirmed and owns but
  whose rule fit or calibration it could not settle, instead of dropping it at
  detection. The Orchestrator promotes it to a graded finding or clears it into
  `Not flagged`. Detection and filtering are now separate jobs: suppressing at
  detection made the review under-report, since a model that is told to be
  conservative follows that instruction literally. The standalone skills run the same
  split as two passes in one head. `(verify)`, `HANDOFF`, and `CANDIDATES` carry three
  distinct meanings and a disambiguation table keeps them from being conflated.
- **`references/severity.md`** — the master severity table (22 rules), the definition
  of each severity, and the anti-anchoring rule, in one place. `/start-cr` and
  `quality-review` read it instead of each carrying a copy that had to stay
  byte-identical.
- **`references/scope.md`** — the in-scope/skip lists, the language-applicability
  rules, the dependency-manifest note, and the mechanical convention read, shared by
  all three surfaces.
- **A worked report example** in each surface, alongside the skeleton — a filled-in
  report steers format more reliably than a template of placeholders.
- **An XML `<scanner_brief>` template** for the `/start-cr` fan-out, replacing the
  prose list of what each Scanner receives.
- **`Contents` blocks** in the rules files over 100 lines, so a partial read still
  shows the full scope of the file.
- **A quality eval track** — `prompts/quality.txt` plus three fixtures: vocabulary and
  skeleton adherence, a recall gate (a seeded high + medium + nit must all surface),
  and a noise gate (five documented look-alikes must stay non-findings). The suite
  previously covered only `comment-review`. The recall and noise gates pass on both
  sonnet-4-6 and opus-5 in every measured run; the skeleton test is flaky (4/8–7/8,
  no stable model split) and is documented in `evals/README.md` as indicative rather
  than pass/fail.

### Changed

- **Narration and length** — each surface carries a short `<review_tone>` block:
  one sentence before the first tool call, updates only on a real finding or a change
  of direction, outcome first in the wrap-up, and the report matched to the findings.
- **Register calmed.** `MANDATORY`, stacked emphasis, and the most redundant negative
  phrasings are gone; the instructions they carried are unchanged. Aggressive phrasing
  now overtriggers rather than helping.
- **`comment-review` enumerates every comment before judging any of them** — a run of
  similar-looking banners is where one quietly went unlisted, and a skipped comment
  reads as a KEEP to the author.
- **Length, measured against 0.1.0.** `quality-review` is 341 → 320 lines and
  `comment-review` 182 → 205; `/start-cr` grew 436 → 530, carrying the collection
  protocol and the reconciliation check on top of the worked examples and tone blocks.
  The shared-reference extraction paid for the additions on the skills but not on the
  command. Both skill bodies sit under the 500-line guidance, which covers SKILL.md
  rather than the command.
- **The report skeleton is stated as unconditional and code-free.** A `simplicity`
  rule had told the scanner to "show the unified version concretely", which the model
  read as a licence to paste a rewritten body into the report — directly against the
  report's clause-only contract. All four quality rules files now state that a
  suggested fix is one clause. This reliably removed fenced code blocks from quality
  reports; the surrounding header structure is still not deterministic (see above).

### Removed

- **Self-verification scaffolding** — the separate severity self-check pass (redundant
  with the anti-anchoring rule beside it) and the repeated "read your own suggested fix
  back one more time" re-checks, which were stated up to five times across the
  surfaces. Opus 5 verifies its own work unprompted, and these compound into wasted
  tokens. External checks — build/tests after a structural change, Read-before-edit,
  locating a site by content rather than line number — all stay.
- **`quality-review`'s >20-file fan-out (Step 1.5, ~50 lines).** The path was never
  validated, the background-subagent plumbing it relied on delivers status without
  findings, and Opus 5 delegates more readily than the models it was written for. The
  skill is now inline-only and points at `/start-cr` for a diff too large to hold at
  once; `Task` is gone from its `allowed-tools`.
- The stray `skills/comment-review/evals/` directory — its fixtures were byte-identical
  duplicates of the canonical suite and its `evals.json` was superseded by
  `promptfooconfig.yaml`.

### Fixed

- **The `HANDOFF`/`CANDIDATES` reconciliation is published as one counted line above the
  report.** Step 4 already required an itemized check, but left it unwritten, and across
  four measured runs 2 of 74 side-channel entries still reached no home — both `HANDOFF`s
  into the `tests` family, one of them (a spec file's free-string `describe`) gone with no
  `Not flagged` line to show for it. Both losing runs had asserted "every handoff routed"
  without counting; the one run that published counts matched an independent recount
  exactly and lost nothing. The line now reads `N handoffs + M candidates → A merged ·
  B own bullet · C boy-scout · D Not flagged` with `A+B+C+D = N+M`, so an unrouted entry
  surfaces as arithmetic that will not close instead of a check never written down. Volume
  is a partial confound — the two losing runs were also the largest (19 and 29 entries
  against 18 and 8).
- **`allowed-tools` was missing `Write`.** Two of four measured runs used it in the apply
  phase — creating a spec file the review found missing, and rewriting a util wholesale —
  both squarely within what the apply menu offers, so the declaration was the stale half.
  Step 6 now scopes it: `Write` creates a file that does not exist yet, every change to a
  file already on disk goes through `Edit`, and a Scanner still writes nothing at all.
  Without that scope the frontmatter and the body pulled opposite ways — the body said
  "apply with `Edit` only" — and the wholesale-rewrite run is what the `Edit`-only half
  was there to prevent.
- **`CANDIDATES` had no home in `quality-review`.** The skill reads all four quality rules
  files, and each tells the reader to park an unsettleable site in a `CANDIDATES` block
  for whoever merges the review — but the skill runs both passes in one head, has no
  merger, and declares its skeleton the whole report. The site would have left as a stray
  section or not at all. It now lands on `Not flagged` with the doubt named. `Not flagged`
  had drifted the same way: `/start-cr` gained an own-bullet escape for an entry that is a
  real problem with no rule to land on, while `quality-review` still mandated one line
  total — the compression that loses it.
- **Scanners are dispatched unnamed and collected from their `<task-notification>`.**
  The collect step had named each Scanner and told the Orchestrator to `SendMessage` it
  and "block on that reply". `SendMessage` does not block — it returns a routing receipt
  and hands control straight back — so the step specified behaviour the tool does not
  have. Naming also routes a Scanner into the agent-teams mailbox, which replied in one
  measured run and not at all in another: five lenses idle, nothing merged, and roughly
  half the run's scanner compute spent on lenses that never delivered a word. An unnamed
  Scanner instead delivers its full output unprompted in the `<result>` block of its
  completion notification, in three of three measured runs. Fail-closed now triggers on
  an empty or truncated `<result>` rather than on an idle signal, and chasing a slow
  Scanner is called out as counterproductive — it makes the Scanner regenerate its whole
  output, which can land after the merge has already rendered. The apply-phase editor
  fan-out rested on the same misattribution (it blamed backgrounding for what naming
  causes) and is corrected alongside it.
- **A Scanner could write into the working tree.** Its contract said only "does not edit
  files", and in two measured runs a Scanner created a scratch TypeScript file inside the
  user's repository to typecheck a hypothesis against. The brief now states that a
  Scanner writes nothing into the tree — neither the files under review nor a probe file
  — and settles a doubt by reading the type, the signature, or the call site, marking the
  rest `(verify)`. Scanners still spawn as `general-purpose` and hold `Write`, so this is
  a contract, not an enforcement.
- **`quality-review`'s `description` was 1153 characters, over the hard 1024-character
  limit** for a Skill description; trimmed to 1007 with every trigger phrase kept.
- **`quality-review` declared `allowed-tools: … Task`** while the subagent tool is
  named `Agent`. Moot now that the skill does not delegate, but it would have failed
  had the fan-out ever fired.

## [0.1.0] - 2026-07-23

### Added

- Initial release: `code-review` merges the `comment-review` (0.5.0) and
  `quality-review` (0.4.0) plugins under one fan-out orchestrator.
- **`/start-cr` command** — resolves review scope once (current branch diff by
  default, or explicit paths / `--base`), then dispatches **five parallel
  scanners**, one per lens: comments (`R1`–`R12`), readability & tests, naming &
  module, objects & patterns, simplicity & types. It merges their findings
  (dedup, most-specific wins), re-grades quality severities centrally, renders one
  per-file report with the comment and quality vocabularies side by side, and ends
  in a single risk-cut apply menu. It never edits during the review; once fixes are
  approved, mechanical batches fan out across per-file editor subagents (ownership
  disjoint by file) while structural changes are walked one at a time, and every
  site is re-located by content — Scanner line numbers are treated as estimates.
- **Standalone skills stay invocable**: `comment-review` (comment quality only)
  and `quality-review` (quality & craft only) remain available for a single-lens
  pass, sharing the same rule text as `/start-cr`.
- **Per-lens rules files** (`references/rules/<lens>.md`) are the single source of
  truth for each lens's rule text, read by both the standalone skills and
  `/start-cr`. One shared `scripts/get_changes.py` resolves the diff scope.
- **`tests` · `test-fidelity` rule** — flags a test whose name or fixture claims a
  boundary its assertions don't actually check (passes while guarding the wrong
  thing).
- **Concurrent fan-out runs in the background** — `/start-cr` emits its five scanners in
  one message, which runs them concurrently; a concurrent fan-out is backgrounded by the
  harness (a `run_in_background: false` flag can't make it synchronous), so the
  orchestrator waits for the five completion notifications and never polls, pre-reading
  the diff while it waits. Editor subagents in the apply phase stay foreground.
- **Cross-lens `HANDOFF`** — a Scanner routes an out-of-family finding to the
  orchestrator, which grades it against the master table instead of losing it in
  prose.
- **`(verify)` resolution before apply** — a finding a Scanner couldn't confirm (a
  `needless-cast` above all) is verified centrally before the report and never enters
  an apply batch unconfirmed.
- **Severity self-check** — the orchestrator checks every finding's severity against
  the master table before rendering, so one rule can't appear with two severities.
- **Apply menu capped at four options** — the four canonical risk buckets are the
  whole menu, honoring `AskUserQuestion`'s limit.
- **Severity vocabulary pinned** — a Scanner grades `high`, `medium`, or `nit` and
  nothing else, including in lenses whose own rules file lists only one of the three.
- **Cross-lens convergence is a confidence signal** — a finding several Scanners
  reached independently leads its file and is a headline candidate; convergence never
  moves severity, which stays verbatim from the master table.
- **Editor fan-out has a countable threshold** — the safe batch fans out on four or
  more files not yet read this session, and is applied inline otherwise, so an editor
  never pays a second read for a file the orchestrator already holds.
- **Scanners resolve their own doubts** — `(verify)` is reserved for what a Scanner
  genuinely cannot check (runtime behaviour, out-of-scope files) instead of being the
  default for any uncertain finding.
- **`Not flagged` may itemize** — a real problem with no rule to land on gets its own
  bullet instead of being compressed into a subordinate clause.
- **Findings sections hold findings only** — a checked-and-cleared item goes in prose,
  never in the finding shape with a dash where the severity belongs.
- **A fully added file has no boy-scout findings** — every finding in a status-`A` file
  is primary, since the whole file is code the change introduced.
- **Duplication findings sweep the whole file** — a Scanner flagging repeated code lists
  every copy in the file, not just the ones inside the diffed hunk, so the extraction
  fix can't leave a straggler behind.
- **Convention sources include `.claude/rules/`** — Step 2 reads every `.claude/rules/*.md`
  (and re-asserts the repo-root `CLAUDE.md`/`AGENTS.md`) before dispatch, so a
  repo-sanctioned convention such as an `AGENTS-NOTE:` anchor-comment prefix can't surface
  as a finding.
- **Scope list reused, not recomputed** — Step 1 reuses the file list detection already
  produced for `uncommitted`/`committed`, re-running the script only for the `Both` scope.
- **`simplicity · dead-code` rule** — flags code that can never run or whose result is
  never used (an unreachable branch, an unread binding); graded `high`.
- **Dedup keeps the higher severity** — when overlapping findings merge across a severity
  gap, the surviving bullet carries the highest severity of the overlap, so a `high` can't
  be demoted under a `medium` root cause.

### Documentation

- README states plainly that this is a craft review, not a security or correctness
  audit.

## [0.0.0]

- Scaffold.
