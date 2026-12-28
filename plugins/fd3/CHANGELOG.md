# Changelog

All notable changes to the **fd3** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.2] - 2026-12-28

### Changed

- One agent runs every review lens only on a change of at most three files that code-review also cut into at most two
  parts, about 48,000 characters of diff. Three very large files now get one agent per lens.

## [0.7.1] - 2026-12-09

### Fixed

- The implement workflow accepts findings from code-review's new `regressions` lens. Its merge
  result schema rejected that family before, so a review that raised one failed the run.

## [0.7.0] - 2026-11-30

### Added

- `/fd3:implement` asks which external reviews to add to each branch's first review when the
  collegium plugin is installed: Codex, omp, both or none. The Codex review was wired into the
  workflow before but never offered, so it could not run.
- The workflow's `ompReview` input passes `cr-prepare --omp` and runs the omp review in its own
  scanner, beside the Codex one.

## [0.6.0] - 2026-11-24

### Added

- `evals/real-runs/`: a private set of real build-spec → split-to-tasks → implement-tasks runs (the spec as split read it, the tasks as split wrote them, the grill Q&A, repo snapshots at each base, the transcripts), kept in R2 and restored with `pnpm eval:data pull fd3/real-runs`.

## [0.5.5] - 2026-11-18

### Fixed

- `split-to-tasks` no longer stops when `origin/<default>` only moved a pin's lines: when the cited text is unchanged, the tasks cite its new lines, the spec stays as it is, and the report lists each moved pin with its old and new lines.

## [0.5.4] - 2026-11-17

### Fixed

- The README and the task template described `done` as "nothing left for a human". Under review
  `yes` a branch reaches `done` while findings left open wait in the run's report; only a `gated`
  review's findings keep it `merged`. Both now say so.
- The README and `implement-tasks` put the review at nine to eleven lens agents; with
  code-review's new `hookify` lens the top is twelve.

## [0.5.3] - 2026-11-16

### Changed

- shorter description in `plugin.json` and the marketplace listing, at most two sentences
- the README no longer points at the removed `feature-delivery` plugin

## [0.5.2] - 2026-10-28

### Fixed

- the implement workflow's `cr-merge` result schema accepts the `coherence` and `assumptions`
  families, so a review with those lenses active no longer fails its schema; the review's lens
  count reads nine to eleven

## [0.5.1] - 2026-10-28

### Changed

- the delta review of the automatic review fixes runs only the `correctness` and `security`
  lenses, as a repair's review already did; on real runs every craft finding it raised went to a
  human, and none was a correctness or security defect

## [0.5.0] - 2026-10-25

### Added

- `fd3:ci-runner`, the sub-agent the implement workflow's baseline and CI runners run as: it has
  every tool a runner uses but none that schedules a later turn or watches a background command
  (`ScheduleWakeup`, `Monitor`, `CronCreate`, `RemoteTrigger`)

### Changed

- a later phase's merge hold is a task frontmatter field, `merge-after: [<branch>…]` (a branch of
  another repository as `<repository path>:<branch>`), identical on every task of a branch and
  listing only what its stack chain and `depends-on` edges do not already hold it behind;
  `split-to-tasks` writes the merge order there instead of in the split report or a task `## Note`,
  `task-graph.mjs` parses and checks it (unbuilt branch, two values on one branch, landing loop) and
  prints every branch's transitive merge order as `landing`, and `implement-tasks` orders the
  pull-request proposal from it, falling back to the report's prose only for tasks split before the
  field existed
- a spec's session files live in a git-ignored session folder beside it, named the spec's filename
  without `.md`, plus `.session/` (`spec/out.md` → `spec/out.session/`): `write-spec` moves the
  closing notes (`notes.md`), the question ledger and the research directory there instead of
  beside the spec as `<spec>.notes.md` and `<spec>.research/`, and creates the folder with a
  `.gitignore` of `*`, so `git status` shows only the spec and its `evidence/`; the
  grilling keeps writing to the scratchpad until the spec has a path, a post-verdict decision is
  appended to the folder's `notes.md`, `validate-spec` dispatches write their reports into its
  `research/`, the template keeps it out of the companion links, `split-to-tasks` schedules no
  task for it, and `implement-tasks` keeps it out of every commit option
- an `AskUserQuestion` option whose answer needs typed detail ("Elsewhere — I'll name it", "a change
  to make") is never recommended or first: `question-batching.md` puts the concrete choices first
  and routes the detail through the tool's free-text answer, and a `build-spec` re-entry that names
  no reason recommends re-validating the spec as it stands; `validate-spec` asks for a fact only
  the user holds with the outcomes it can apply as options, never with "name it" as the
  recommendation

### Fixed

- a CI runner waiting on a long command runs its exit-file wait in the foreground with the Bash
  timeout at 600000 and never ends its turn on a `ScheduleWakeup` or a backgrounded wait: on the
  long-command eval a Haiku runner whose 120 s default wait was moved to the background scheduled a
  wakeup and returned the build as incomplete in 1 of 3 trials, and once more in 6 trials after the
  prompt banned it, so the baseline and CI runners now run as the `fd3:ci-runner` agent, which has
  no `ScheduleWakeup` or `Monitor`; the log it waits on is a fresh
  `mktemp` path under `$TMPDIR`, since `$TMPDIR` outlives a run and a fixed name found an earlier run's exit file
  and passed a build that had not finished
- review scans of the four craft lenses run on the session's model again, as `/start-cr`'s do: the
  A/B that moved them to Sonnet was confounded by a code-review fixture defect, and on the fixed
  fixtures Sonnet 5.5 tied Opus 5.5 on quality at about 30% more cost
- the session scratchpad is defined where `grill-topic`, `write-spec`, `validate-spec` and
  `implement-tasks` first use it: the scratchpad directory the system prompt names, or else one
  `mktemp -d "${TMPDIR:-/tmp}/fd3-<topic-slug>.XXXXXX"` whose literal path the session keeps, never
  inside a repository; headless sessions get no scratchpad line and the model invented
  `scratchpad/`, `.scratchpad/` and `notes/` in the working tree

## [0.4.0] - 2026-10-25

### Added

- `tests/workflows/` — a model-free `node:test` harness for `implement-run` and `repair-run`: each
  agent call is answered by scripted rules keyed by its label, and the tests pin the wave, merge,
  CI, review-routing and repair flows and each agent kind's prompt invariants; CI runs it on every
  fd3 pull request
- `scripts/task-graph.mjs` parses a tasks directory, checks its graph (cycles, edge order, statuses,
  one `branch-base` per branch, repositories, spec pointer) and prints the workflow's `tasks`
  argument as JSON; `implement-tasks` step 1 and the split's post-write coverage re-run use it
  instead of a hand-written parser
- `implement-run` and `repair-run` take a `decisions` list — the user's settled answers from earlier
  report rounds — and reviewers and fixers treat a finding that would undo one as reserved;
  `repair-run` adds each repair's own instructions
- `implement-tasks` asks at the close whether to remove the worktrees and merged task branches,
  recommending it, and never removes a task branch with unmerged commits
- CI and baseline runners wait for every command's exit line; a command left running comes back as
  `incomplete` (baseline: `completed: false`), is re-dispatched once and then reported as no verdict,
  never as a failure a fix round chases; a baseline command without a verdict is run on every branch
- review results fd3 never surfaced reach the HIL list: real problems with no rule (`unowned:`), the
  `/security-review` pointer for skipped files, and comment MOVE verdicts
- `implement-run` takes `knownBases`, so a prerequisite base step 1 resolved raises no graph item
- branches stacked on a repaired branch join the repair run with no instructions: refreshed onto the
  repaired base and validated, with no repair agent or review
- `grill-topic` keeps `research/INDEX.md` — one entry per answered lookup question with its
  condensed answer, sources and report file — and every decision in the closing notes points to
  its entries; `write-spec` writes from the index and opens a raw report only to quote it

### Changed

- a spec changes after its verdict only through `/fd3:build-spec <spec>` re-entry, which applies a
  change the user brings through the notes and `write-spec` before validating; the spec stays at the
  path build-spec wrote and is never moved or copied; the re-entry focus list comes from the spec's
  own verdict line, not `git log`, so an untracked spec re-enters the same way
- `validate-spec` lists what goes to the user in one place (a user-held fact, a parked choice, a
  repair choice, the owner of a claim that would end `blocked`); `deferred` now names only the
  claim status, and a choice handed to a later stage is a "parked choice" in `spec-rules.md` too
- `build-spec` stages 2 and 3 move to `references/build-spec-stages.md`, read when the user confirms
  or a re-entry starts, so they stay out of the grilling context; stage 3 is an ordered list of what
  to do after each validation return, with the same rules
- "a parked choice is not a gap" is stated once, in `spec-rules.md`; `grill-topic`, `write-spec` and
  `validate-spec` point to it
- the round mechanics of an access request move from `fact-routes.md` into `grill-topic`, the only
  skill with rounds
- `implement-tasks` appends a granted confirmation to the task's `## Note` as a `Consent:` line
  before launch, so the implementing agent reads it
- the spec exists once: `split-to-tasks` writes no task that commits or copies it onto a work
  branch, `implement-tasks` commits it only where it already lives, and a spec discrepancy found
  during implementation or repair is a HIL item routed to `/fd3:build-spec`, never an orchestrator
  edit or a repair instruction
- `split-to-tasks` keeps branch landing facts (base, merge order, draft pull request, retarget) in a
  per-branch section of `<spec>.split.md` and only task facts in a task's `## Note`;
  `implement-tasks` reads the report's `## Branches` and `## Still owed` sections in step 1 and
  carries them into the pull-request proposal
- `implement-tasks` records each workflow report's path in `implement-answers.md` and passes it as
  `reportPath` on a later invocation, so a relaunch after `/clear` skips the re-scout and re-baseline
- the review question quotes the measured cost: three fifths to three quarters of the workflow's
  spend
- `split-to-tasks` decides every edge it derives with one authorship-not-landing test, defined in
  its own step before grouping and stacking use it, and keeps an order the spec's build order binds
  inside a phase as an edge; the fork-renderer dispatch is gone, and the written files are
  re-checked for coverage either way
- `implement-tasks` keeps its close and the repair-run launch contract in `close.md` and
  `repair-launch.md` beside the skill, read when they are needed
- the review report is `cr-report.md`: Claude Code refuses a sub-agent's write to `report*.md`
- a repair review drops KEEP lines and lists boy-scout findings apart from open work; the close
  recommends per review item with an "all fixable" option and names tasks by `name:`, never by
  split code; a branch is never set `done` on the orchestrator's own build
- every fixer edits with the Edit tool only; a merge conflict in a generated file is regenerated;
  fix-cr adds no name the module exports and imports no shared value from a repository or adapter
- a CI runner's `dirty` field that is prose, not porcelain, is a missed status, not tree edits
- the toolchain scout keeps virtualenvs and caches out of the worktree
- a repair review reads the branch's own copy of the spec
- the checklist rides on each question batch and the close only, never on the first reply or any
  other step
- `build-spec` validates the capped third pass's own body edits and relays write-spec questions in
  their own wording; `write-spec` runs probes in a detached worktree; the researcher asserts nothing
  about the project's own code; `grill-topic` blocks a question on a running lookup that covers its
  subject
- `split-to-tasks` clears origin drift that breaks no claim the spec makes about the path, and cuts
  a protected path only when its approval differs from the rest of the unit

- `split-to-tasks` reads `CODEOWNERS`, branch protection and the repository's consent list in step 1
  and asks any required consent in its own batch; no task note asks for a confirmation, and
  `implement-tasks` collects any that still does into its first batch
- `split-to-tasks` draws `depends-on` edges only from shared files, symbols or migrations: a later
  rollout phase alone is a merge order; ripple consumers depend on the shape owner, and docs or
  changeset tasks on the change they describe
- `validate-spec` treats its own evidence block, verdict and `Checked at:` lines as the record, not a
  spec edit; `build-spec` re-invokes only on body edits and runs at most one post-verdict pass
- `validate-spec` takes the previous status as text, never a transcript pointer; keeps verdicts to
  `ready` / `not ready`; rewrites the header status each pass; runs repository scripts only as probes
  in its detached worktree; and treats accepting a risk as the user's repair choice
- `build-spec` routes a decision taken after the verdict through `write-spec`, which applies only
  what the notes add to an existing spec; `write-spec` shows every assistant-taken decision in its
  closing batch, without a "ratify all"
- Question batches cost every option, naming the decisions it opens; `grill-topic` asks the scope
  boundary in round 1 when the topic leaves it open
- `implement-tasks` recommends committing the spec and tasks alone, never the notes file or research
  directory; names a disabled `code-review` plugin and its enable command; asks before repairing a
  failure the branch did not cause; and never edits a running workflow's branches
- Review fixes go through the Edit tool, each security fix in its own commit; a security fix that
  changes who may reach what, or any fix that would change behaviour the spec states, waits for a
  human in both review modes
- The review question counts seven to nine lenses, with the code-review `correctness` lens
- An implementing agent reads the task's `## Note` as part of the task, and a `Consent:` line there
  grants exactly what it names — it no longer stops on a protected path the user already allowed
- CI and review fixers read the `Consent:` lines of their branch's task files too, so a fix round no
  longer reverts a consented change or skips its failure as awaiting an approval already given
- Each branch's CI verdict is the full gate, run first; fix rounds still verify scoped, and the full
  gate runs again at the end only when a fix moved HEAD past the commit it graded (CI results now
  carry `head`). A branch whose first full verdict still stands gets its task files marked by one
  cheap agent, or by that run itself when no review follows it
- `cr-prep`, wave merges and base refreshes run on Sonnet: they do git and scope resolution, and a
  merge conflict that needs judgment is still aborted and reported
- `repair-run` reviews a repair narrowly: one decision-conformance agent reads the repair's diff
  against the quoted decisions and reports changes no decision asked for and decisions not carried
  out, and only the `correctness` and `security` lenses run over the repair delta; craft lenses no
  longer read repairs. Findings rated safe in the repair's own hunks are fixed in the same run by
  one fixer with no further review (never a security fix, and
  never one that changes access or spec-stated behaviour); the rest stay `review` items, and boy-scout findings stay apart
- a review whose change has at most three judged files dispatches one `cr-scan` agent with the
  whole lens list (`--lens a,b,c`) instead of one agent per lens; each lens it leaves out or that
  judged nothing still makes the review dead. Requires the matching `code-review` change
- `cr-prep` reads the `elements:` and `decisions:` frontmatter of the branch's task files and passes
  their union to `cr-prepare` as `--spec-focus`, so the spec and correctness lenses judge the change
  against those first; omitted when there are no codes, no task files (a repair of a branch without
  them) or no spec. Requires the matching `code-review` change
- `implement-tasks` counts repairs per branch (`Repairs:` in `implement-answers.md`); from a
  branch's second repair round on the close recommends pushing its open `review` items as is, and a
  third repair of one branch is never offered or recommended — only run when the user names it
- `repair-run` is folded into `implement-run` as `mode: "repair"`: the recon, CI, fix-prompt, review,
  finding-filter, consent, refresh and done-marking code the two scripts duplicated now exists once,
  so a fix reaches both modes. `/fd3:repair-run` leaves the `/` menu, and `implement-tasks` launches
  a repair as `implement-run` with `mode: "repair"` and the same repair arguments

### Fixed

- an implement run's base refresh, like a repair's, returns refreshed when the branch already
  contains its base, instead of leaving that case to the agent's reading of "merge"
- a repair's final full gate gets the one fix round an implement run's has, so a failure the review
  fixes left mechanical — a stale derived artifact — no longer goes straight to a human
- repair-mode fixers are told, like implement fixers, that a caveat says only what the parent
  could not otherwise know — following the prompt is not one
- CI verdicts are no longer voided by files the toolchain itself writes: the baseline records them,
  and a new untracked file is a caveat rather than a fault
- A CI fix round that commits nothing ends the loop; fixers see pre-existing failures and skip
  failures in files the branch never changed
- A review whose prepare judged no file, or activated no lens, is no verdict rather than a clean pass
- Each branch's skipped CI commands reach the report
- Prompts acting on a parked main checkout forbid `git clean`, `reset --hard`, `stash` and blanket
  restores, and stage only the agent's own files
- The baseline runs commands without pipes, through a log file, like CI
- The CI result schema's `branch` field matches what the prompt asks for on a detached tree
- Workflow agents may use a skill their task file names for the step
- `validate-spec` may write the evidence overflow files it is told to use
- CI no longer skips a command that fails on the clean base: it runs, scoped where it can be, and
  only failures matching the baseline are pre-existing, so a branch cannot add failures to an
  already-red typecheck or test suite unseen
- A review where every changed file is skipped runs the `spec` lens alone instead of counting as no
  verdict; with no spec, the branch summary records the review as not applicable
  (`review.notApplicable`) and the branch can reach done instead of staying merged on every
  relaunch. A diff with no file at all, or one whose prepare names an alternate base, stays no verdict
- implement-tasks relays a branch whose review was not applicable (every changed file skipped by
  review) as such, never as a clean review
- A repair that reports its decision applied but commits nothing is now a review no verdict and
  leaves its task files unmarked; the empty repair delta used to pass as a clean review and mark
  the branch done with the decision missing from it
- Review findings carry `severity` and `family` as enums of the code-review values, and the filters
  compare them normalised (backticks, whitespace, case), so a decorated `security` or `spec` token
  no longer slips into the auto-fix set; fix and repair results must report `fromSha`/`toSha`, and
  the prepare result its judged file count. `specBound` is set only when the finding line says so —
  the merge agent never sees the spec, so it no longer claims to compare against it
- The spec exists once, at `specPath`: a repair review's spec lens no longer reads a copy tracked on
  the branch, and implement, fix and repair agents never edit, copy or commit the spec — a needed
  spec change comes back as a caveat or blocked reason naming `/fd3:build-spec <spec>`
- Baseline, merge, CI and fix prompts open with the toolchain report and the baseline inside
  `<toolchain_report>` and `<baseline>` tags and give their instructions after, referring to the
  tags, so the rules no longer sit behind kilobytes of embedded data
- A review lens that judged only part of its files reaches the HIL list as a notice naming its
  `K of M`; only a lens that judged none was caught before
- The review fixer fixes every site a finding names, pre-branch copies included: the merge's
  duplication sweep lists every copy, and "never touch problems that pre-date this branch" told
  the fixer to leave them, which it overrode on its own
- Review scans run as the `code-review:scanner` agent — no `Edit`, `Agent`, web or MCP tools, no
  `CLAUDE.md` beside the conventions note — and so need a code-review release that ships it
- Review scans of the four craft lenses run on Sonnet, as `/start-cr`'s do; a lens-list scan and
  every other lens keep the session's model

## [0.3.0] - 2026-10-12

### Changed

- `implement-run` review fixes security findings and boy-scout findings whose fix is rated safe
  instead of holding them for a human; spec, report-only, unfixed and fix-review findings are
  reported without holding the branch at `merged`. `review: "gated"` keeps the earlier hold, in
  `implement-run` and `repair-run` alike
- `implement-tasks` keeps an agent's in-task judgment calls as built and lists them under
  *Decisions taken for you*, repairs a CI failure without asking unless the fix changes behaviour,
  sends doc drift its own changes caused straight to a repair, batches a report's decisions, writes
  `HIL_ACTIONS.md` unasked, and never asks whether to relaunch, rerun or continue
- `implement-tasks` closes with one report and one question batch: pull requests, decisions taken
  for the user, open review findings. It prints the push commands where the repository reserves
  pushing to a person, and prints the cleanup commands instead of asking
- `implement-tasks` saves its first batch of answers in `implement-answers.md` next to the tasks
  directory, and a later run asks only what that file leaves unsettled
- `implement-tasks` recommends committing the files a spec links to along with the spec
- A choice the spec's own team could make today is no longer a declared gap: `spec-rules`,
  `validate-spec`, `write-spec` and `grill-topic` settle it during build-spec instead of parking it
  for the split or the implementation
- `write-spec` writes the whole document when a landing unit crosses the size threshold, and closes
  its report with one batch: the proposed subdivision and the decisions it took while writing.
  Research dumps and scripts nothing cites stay in the scratchpad
- `build-spec` resumes a validation pass that handed up questions instead of starting a fresh one,
  and sends its own doubts to the running skill instead of asking them itself
- `split-to-tasks` stacks a branch only on the branch it builds on, stacks on a prerequisite pull
  request the spec names without asking, borrows the branch convention of another repository the
  spec touches, and stops asking questions whose answer changes no task file or follows from the
  spec's evidence
- `grill-topic` numbers sub-questions `4.1`, `4.2` and letters every option, closes each round
  with the labels it expects back, numbers a blocked question only when it goes out, reads
  positional answers when only one mapping fits, and never announces a round it has not posted
- README rewritten for first-time readers: requirements (dynamic workflows, `gh`, MCP servers,
  `code-review` 0.4.0 or later), the three commands, build-spec's re-validation mode, the files fd3
  writes, the internal skills and workflows marked as internal, and a glossary

### Fixed

- `implement-run`'s mark-blocked agent no longer commits the task files it edits
- The CI runners in `implement-run` and `repair-run` read the branch and the tree state with
  `git -C <worktree>`, so a shell that reset to the main checkout no longer discards a passing
  verdict; a discarded verdict takes back the `done` marks it left
- `implement-run` and `repair-run` re-scout the toolchain on a branch that changes what defines
  validation, so a repository bootstrapped by the run is no longer checked with install and build
  alone
- `repair-run` repairs a branch stacked on another repaired branch after its base, and merges the
  repaired base in before validating it
- `plugin.json` author reads `Mateusz Gostański <mg@grixu.dev>`, matching the other plugins
- `implement-tasks` describes review as one agent per active lens, six to eight, not all eight —
  `cr-prepare` leaves `performance` and `spec` inactive when the change gives them nothing to judge
- `repair-run`'s CI result schema declares the `skipped` field its prompt asks the runner to fill
- `build-spec` relays validate-spec's questions through `AskUserQuestion`, numbered, as it already
  did for write-spec's
- The `researcher` description says it takes one or more questions; the `researcher` and
  `toolchain-scout` descriptions drop their dispatch examples, the scout's describing a subtree
  hand-off no caller makes
- `CONTEXT.md` and the README glossary match the current skills: build-spec invokes validate-spec,
  long codebase sweeps go to `general-purpose`, write-spec asks about oversized landing units, and
  a safe boy-scout fix is applied automatically outside `gated`

## [0.2.0] - 2026-10-03

### Changed

- `split-to-tasks` turns each declared gap — a `deferred` claim with an owner and a placement —
  into an operational task naming its owner, instead of stopping the split; a `blocked` claim,
  which nothing owns, still stops it
- `split-to-tasks` shows the full six-column table in its reply, `elements` included
- `split-to-tasks` and `implement-tasks` make their first tool call in the same reply as the opening
  checklist — a reply that only announced the checklist ended a headless run with nothing done
- `grill-topic` posts a round's unblocked questions while a lookup runs, instead of holding the
  whole round and ending the turn on "waiting"

### Added

- `implement-tasks` reviews each branch with the `code-review` plugin's headless skills —
  `cr-prepare`, one `cr-scan` agent per active lens, `cr-merge` — after its scoped CI passes;
  `safe` and `structural` findings are fixed and the fixes reviewed again, while `spec` findings,
  `security` fixes, boy-scout findings, report-only findings and any finding the fixer left
  unfixed go to the user as `review` items. `repair-run`
  reviews each repair's own commits the same way, and a repair reopens a `done` branch
- `/fd3:build-spec <spec path>` re-enters at validation for a finished spec — no grilling — and
  validates every edit made after the final verdict, including a move or a header rewrite
- The validation verdict line is followed by `Checked at:` with each repository's commit, and
  `split-to-tasks` stops when `origin/<default>` has since changed a file the spec cites
- `split-to-tasks` turns a commit sequence the spec binds inside a branch into `depends-on` edges
- Evals — `split-stale-origin` and `build-spec-reentry`, with a fixture `SETUP.sh` hook in the
  sandbox reset for scenarios that need a remote
- `grill-topic` writes what the conversation established before the command into the research
  directory before round 1, and keeps a question ledger file — round numbers, answers and
  carry-overs no longer live only in a context that gets compacted
- The spec template caps every table cell at two sentences and sends longer evidence to
  `evidence/<section>.md`, with a per-pass overflow file for a validation block that outgrows the
  appendix
- `split-to-tasks` cuts a protected path — one guarded by `CODEOWNERS`, branch protection, or a
  required review — into a delivery task on its own branch, so one external approval no longer
  holds a whole landing unit
- A `depends-on` edge between two tasks on the same branch must name the file or symbol they
  share, in the dependent task's `## Note` and in the report; an edge that cannot be named is
  dropped, because it only serialises the implementation stage
- Evals — four scenarios covering the defects this round fixed: a split over a spec whose
  `ready` verdict carries a declared gap, a split over a `CODEOWNERS`-protected path, a
  validation of an ownerless gap, and a grilling run whose two bookkeeping files must land in
  `notes/` and `research/`

### Fixed

- `split-to-tasks` never writes a verdict line or an evidence block, even when asked, and routes
  an unvalidated or stale spec to `/fd3:build-spec` — a hand-written pass is not a validation
- A gap the spec already declares with an owner and a placement is `deferred` on sight — it never
  reaches the user as a question, and it never lowers a verdict or a phase row
- An operational task exists only for hand-run steps no repository carries; a phase's own
  verification rows are run by the repositories' checks and raise no task
- A `ready` verdict no longer hides an ownerless gap: `validate-spec` returns `ready` only when
  every claim is `verified` or `deferred`, and asking the user for an owner is the last move
  before a claim is recorded `blocked`
- `build-spec` re-invokes validation when the previous pass edited the spec, not only when the
  verdict was not ready — a `ready` verdict on a document that same pass rewrote judged the
  version before those edits — and each re-invocation carries a focus list of open findings and
  edited sections
- The validation return prints all twelve check rows with their fixed numbering and short names,
  and the report reference says to re-read it after a compaction
- A pass that hands questions up sends its report with them — the twelve rows, the findings it
  already holds and a `not ready` verdict, with the handed-up items under *Still open* — instead
  of promising the table once answers land that may never come
- `validate-spec` edits only what a finding of that pass names: on a spec whose checks all pass it
  leaves the file byte-identical apart from the appended evidence block
- A HIL CI failure is diagnosed by running the failing check in the branch's worktree, not by
  grepping the source for what the message suggests
- A repair `instructions` line says what to change and never asks the agent to validate — the
  workflow runs CI itself, and a second pipeline on the machine is exactly what validation cannot
  tolerate
- The closing proposal names each branch's worktree path, whatever the user decides about pushing
- The split reads the spec at its absolute path and never lets the spec's own commit location
  decide a branch base — a spec committed on a feature or docs branch no longer roots the stack
  there

- CI verdicts now describe the branch they claim to: the toolchain scout reports each command's
  `cwd` relative to the repository root, the CI prompt `cd`s into the worktree and reads
  `git branch --show-current`, and `implement-run` / `repair-run` discard a verdict whose branch
  is not the unit's — previously an absolute `cwd` sent every command into the repository's main
  checkout, so stacked branches were marked done on another branch's code
- A CI runner that edits its way to green no longer produces a pass: regenerating a derived
  artifact counts as fixing, the runner returns `git status --porcelain`, and a verdict from a
  tree carrying uncommitted changes beyond the task files is discarded as `no-verdict`
- A target branch that is the repository's own checkout is now validated in a detached worktree
  at the branch's commit, so the user's uncommitted work and the tasks directory are no longer
  part of the tree under test; merges and fixes still happen in the checkout
- The merge and CI prompts no longer claim the task files live outside the repository — they say
  what actually holds: edit them at their absolute paths, commit nothing, touch nothing else
- `implement-tasks` says that a pre-launch commit of the spec and tasks directory must carry the
  repository's regenerated indexes, or say it did not — a stale one fails every branch at once
- The in-workflow review no longer passes an empty diff as clean: a root branch is measured
  against `origin/<default>` (`diffBase`) rather than the parked branch it was cut from
  (`startRef`), and a review with an empty change, a lens that judged nothing or a skill that was
  never invoked is `no-verdict` — the branch stays `merged`
- Every workflow agent prompt opens with a step guard, so an agent never re-runs the skill the
  relayed user request names
- The baseline worktree is cut detached, so a parked base branch no longer refuses it
- CI runners read each command's own exit status from a log beside the worktree — a pipe into
  `tail` no longer turns a failing suite into a pass
- A CI failure a fix can only clear by changing behaviour goes to the human as a caveat, not into
  the fixer's commit
- `repair-run` commits each human decision separately
- `validate-spec` probes run in a detached scratch worktree and never install, link or modify
  dependencies in the user's checkout
- A check whose only findings are non-blocking reads so in its row, and a regrade between passes
  is recorded
- `build-spec` places the spec in the repository's own layout, never the scratchpad, and relays
  `write-spec`'s questions through `AskUserQuestion` with numbered sub-parts
- `grill-topic` re-checks every answered question whose cost quoted a size when a later answer
  widens the scope
- `split-to-tasks` asks to reuse the branch the spec itself names even when it carries only the
  spec, writes its report after the coverage re-run, and never abbreviates `depends-on`

## [0.1.0] - 2026-09-04

### Added

- `grill-topic` skill — round-by-round design-tree interview over a topic passed as an argument
- `/fd3:build-spec` command — thin entry point that delegates to the `grill-topic` skill
- `researcher` sub-agent skeleton for documentation lookups dispatched from the skills
- promptfoo eval suite under `evals/` — deterministic skill-contract scenarios (validate-spec,
  split-to-tasks, write-spec, grill-topic, build-spec gate) plus explicit-only e2e and
  network/researcher groups, hand-authored fixtures with `DEFECTS.md` contracts, sandbox reset
  script, and a CI smoke workflow
- `implement-run`: baseline pass per repository — after the toolchain scout, a haiku agent runs
  the full validation suite on the clean base; CI and review agents receive the baseline and
  classify matching failures as `preExisting`, so fix agents never fight pre-existing noise
- `implement-run`: scoped CI during fix rounds (orchestrator filters / changed paths), with one
  full run as the final gate before a branch is marked done
- `repair-run` workflow — applies the user's HIL decisions to existing branches (decision text
  is the sole authority; spec reads forbidden), then re-validates with CI only, no code review;
  reuses `toolchain`/`baseline` from the implement-run report
- `implement-tasks` skill: step 4 split into an unblock lane (relaunch `implement-run`) and a
  repair lane (launch `repair-run`), never both workflows at once
- `implement-run`/`repair-run`: reservations channel — review and fix agents receive the run's
  open HIL items and unreachable tasks, so a deliberate gap (a human-reserved migration, a
  blocked task's missing artifact) is reported, never "fixed"; fix prompts carry the blocker
  clause implement prompts already had
- `implement-run`/`repair-run`: fix agents return a structured result (`FIX_RESULT`) with
  `caveats`; implement, repair and merge agents gained caveat channels too (as-built deviations,
  literal-decision side effects, mechanically resolved conflicts), all aggregated into a new
  `caveats` key of the report — flagged facts no longer die in agent transcripts
- `implement-run`: stack-base refresh — before validating a branch that stacks on another unit
  validated earlier in the run, a merge agent brings the base's CI/review fixes in, so the
  stacked branch no longer re-fails and re-fixes the base's problems divergently
- `implement-run`: the full final gate gets one fix round before going to HIL — a mechanical
  failure (a derived artifact invalidated by review fixes) no longer costs a human round-trip
- `implement-run`/`repair-run`: accept an optional `reportPath` — the previous run's report file —
  and read its `toolchain`/`baseline` knowledge with one cheap agent, so a relaunch reuses recon
  instead of re-scouting and re-baselining; the older `toolchain`/`baseline` args still work for a
  caller that already holds the reports
- `implement-run`: operational tasks get `status: blocked` written to their files (previously
  memory-only, violating the state-store axiom); status writes are owned by this writer and the
  done-marker alone
- `implement-tasks` skill: step 4 — read the full report from the notification's output file
  (the inline result truncates), relay totals only from the report's `tasks[]` tally, relay
  caveats; read-only diagnosis of CI HIL items feeding the repair `instructions`; mechanical
  git-op carve-out (merge/revert leaving an intentionally incomplete branch); post-relaunch
  check that branches respect standing HIL decisions; HIL handoff file offer when a run parks
  on human work
- `implement-tasks` skill: step 5 triggers on all repository-bearing tasks `done` (operational
  tasks listed, never gating); cleanup consent decoupled from push consent; untracked tasks-dir
  state-store warning
- task status `merged` — the code has reached its target branch and the target is waiting on
  validation, distinct from `implemented` (code on the task's own branch only); the merge agent
  writes it as part of the merge it just performed. The status reports what happened and is never
  the authority on it: git still decides, and `implemented` and `merged` both re-enter the merge
  round on a resumed run
- `validate-spec`: a blocking finding whose repair would change the spec's scope or reverse a
  ratified decision is handed up as a repair choice — the defect, the repairs to pick between, and
  what each costs — instead of being recorded as a defect nobody may touch; one obvious correction
  is not a choice, and a non-blocking finding never is
- `CONTEXT.md` records the `merged` status alongside the other five

### Fixed

- `implement-run`/`repair-run`: the baseline pass is created in Recon and awaited in Validate, so a
  rejection in between had no handler and would take a multi-hour run down on Node's
  unhandled-rejection default; it now degrades into the same `no-verdict` item a missing baseline
  produces
- `implement-run`/`repair-run`: `maxFixRounds` defaults to 3 — arriving `undefined` made every
  `fixRounds < maxFixRounds` false, silently skipping the CI fix rounds the run exists to perform
- `implement-run`: a `branch-base` naming a branch no task builds is reported instead of silently
  demoting the task to a stack root — `.every()` over no producers is vacuously true, so a typo was
  indistinguishable from a genuine root and lost the stacking order
- `validate-spec`: check 1 is a `spec-template.md` question, not a `spec-rules.md` rule — the
  sentence that routes each check to its file sent it to the wrong one
- fd3 evals: the firecrawl MCP key travels in an `Authorization` header rather than in the URL
  path, where it would reach connection errors, proxy logs and the exported run JSON
- `implement-run`: the stack-base diagnostic carries `slug: null` — every slug-bearing HIL entry
  renders into the human-owned and reservation lists, which tell the implement, fix and review
  agents to keep off a task that is in fact still being implemented
- `implement-tasks`: step 1 checks that every stack base is reachable — a `branch-base` no task
  builds and git cannot resolve becomes a step-2 question instead of a post-run diagnostic. Only
  the skill can tell a typo from a real branch the split rooted on; the workflow sees the task
  files alone, so it cut the branch from the default ref and reported the lost stacking after the
  work was built on it. A base no task builds and naming the repository's default branch or the
  branch its checkout is parked on — the two refs the split can root on — is normalised to
  `baseBranch: null`, so step 2 settles which of them the run uses. Left as a string, the base is
  taken by the start-point chain directly: the first landing unit is cut from it and the step-2
  answer is discarded, besides raising a diagnostic per repository on every run. A base launched
  despite resolving nowhere is passed through, so the report records what was consented to
- `implement-tasks`: a `graph` HIL item is relayed as a diagnostic, not as a parked human step —
  the tasks ran normally, and what it asks for is a corrected task file before the next split; the
  item is raised once per dangling base rather than once per task, since `branch-base` is identical
  on every task of a branch
- `validate-spec`/`validation-report`: check 9 has a pass form of its own, `pass (verified — <what
  you read>)` — the three general `Result` values left a ran-and-holds check 9 with nothing legal to
  write, since `unchanged` on that row reports the document rather than the lookup
- fd3 evals: the split assertions require `branch-base` and `decisions`, the two task frontmatter
  fields they did not cover; a skipped check 9 (`pass (unchanged)`) no longer counts as a pass in
  the clean-spec assertion; the defective fixture carries the template's fifth rollout column and a
  risks-accepted table, so neither produces a sixth finding against its own contract
- `fd3-evals` CI: the path filter covers `scripts/run-evals.sh` and the root `package.json`, and the
  job no longer asks `setup-node` to cache a pnpm store keyed on a lockfile this repo does not commit
- fd3 `description` and README: the published marketplace description was literally `TBD`, and the
  README documented one of two commands, one of five skills, one of two agents and no workflows

### Changed

- `implement-run`: every agent call retries once on a null result; a second null becomes a
  `no-verdict` HIL entry — agent deaths are no longer reported as CI failures, two dead review
  lenses no longer count as a clean review, and tasks are marked `done` in the report only
  after the done-marking agent confirms the files were updated
- `implement-run`: worktrees and target branches are cut from each repository's `defaultRef`
  (fresh `origin/<default>` or the user-chosen base) passed in the new `repos` arg, never from
  stale local refs; review lenses diff against the branch's stack base, not the default branch
- `implement-tasks` skill: mandatory `git fetch origin` in step 1; per-repo base questions in
  step 2 (repo parked on a non-default branch, base behind `origin/<default>`); step 3 states
  the full launch contract, so the model never reads the workflow script
- `implement-run`: CI runner, baseline, and done-marking agents run on haiku (mechanical work);
  code-editing agents keep the session model
- `toolchain-scout`: the output contract now carries a scoped invocation form per command (or
  `not scopeable` with the reason)
- `split-to-tasks`: an element no work item builds is assigned-and-flagged when exactly one work
  item's cited files contain it (stop only when its home is ambiguous); an operational task exists
  for any gate whose hand-run steps no repository carries, dependents or not; a checkout parked on
  a branch carrying the spec's commits makes the first landing unit's branch identity a user
  question
- `validate-spec`: dispatch may partition by disjoint code territories (exclusive, named in every
  prompt), not only by section or repository
- `validation-report` reference: mechanical corrections aggregate into one non-blocking bullet;
  "Closed during this run" is reserved for findings that would have blocked
- `fact-routes` reference: a known one-or-two-call authenticated lookup needs no dispatch — the
  orchestrator makes it itself
- `implement-run`/`repair-run`: CI and baseline schemas gained a `skipped` field — a skipped
  command is reported with its reason, never as passed; CI prompts skip commands the baseline
  already shows failing, quote shell paths, and diff against the stated base (never the branch
  itself); merge results record mechanically `resolved` conflicts so review knows where to look
- `implement-run`: implement prompts state the explicit start-point fallback chain (target
  branch → stack base → default ref) and allow a build when the task's deliverable is a
  generated artifact; a target branch parked as the repository's checkout is declared via
  `repos[].parkedBranch` instead of being discovered through git's refusal
- `implement-run`: per-branch validation summaries carry review `findings` text, not only the
  count — the skill can relay what review caught without mining the journal
- `toolchain-scout`: install commands are always listed as required-in-a-fresh-worktree (the
  caller runs commands in worktrees that share no `node_modules`), and command templates that
  write scratch comparison artifacts must remove them
- `split-to-tasks`: no `depends-on` edge onto an operational task when the spec lets the code
  land before that gate (verification-only dependencies belong in Done-when); a task changing a
  shared identity/contract shape owns the propagation to every consumer, fixtures and seeds
  included, or hands it to a named task
- `validate-spec`: check 1 also catches intra-element contradictions — an element whose own
  requirements cannot all hold at once
- `validate-spec`/`build-spec`: a pass is one invocation; a `SendMessage` resumes a stopped pass
  rather than starting a new one, and a re-invocation is the fresh reading that re-checks the
  previous pass's own edits
- `validate-spec`: check 9 gained a procedure — read how a change of this shape actually lands in
  each repository and check the ownership section's apply mechanism against it; a landing claim
  needs an evidence row, and `pass (unchanged)` there means the check did not run
- `validate-spec`: check 7 covers elements that are not code-shaped, and a plural claim ("both
  monitors", "all three stacks") is checked member by member; check 8 also joins each work item's
  phase and landing shape to the rollout table
- `validate-spec`: a probe measures one direction — where the pass probes what removing something
  costs, it asks what adding it costs
- `spec-template`: work items are a table carrying **Phase** and **Lands as**, the join a task
  split cannot reconstruct; `write-spec` fills both cells last, once the rollout table and the
  landing constraints are settled
- `spec-template`: section 7 distinguishes an ordering that binds the merge from one that binds
  only the deploy — told just "A before B", a split stacks B on A and serialises work that could
  have run in parallel
- `spec-template`: every verification row states **where** it runs — branch, merged base, or a
  named deployed environment
- `task-template`: a Done-when row that cannot pass from a branch at all is named
  **environment-level** and points at the operational task or gate that exercises it
- `task-template`: `decisions:` is a named frontmatter field rather than an invention two splits
  reached for independently
- `split-to-tasks`: under one-branch-per-task only a real ordering stacks — tasks changing disjoint
  targets are siblings, and a stack link costs one full validation ladder per branch downstream
- `split-to-tasks`: a gate that blocks *authorship* is a real `depends-on` edge onto its
  operational task, and a missing operational task for it is a coverage failure
- `split-to-tasks`: coverage also checks that every rollout phase reaches a task, that every
  hand-run gate has an operational task, and that every Done-when row carries one of the three
  classes
- `fact-routes`: the unnamed-dispatch rule binds at every level and travels down in the prompt —
  an agent that fans out is answerable for its children's reports arriving; routing also weighs
  cost, and the model is stated in the dispatch rather than defaulted
- `implement-tasks`/`split-to-tasks`: the workflow checklist is posted before any tool call and
  never compressed to a line or summarised
- `implement-tasks`: the relaunch and repair contracts pass the previous report's path — never its
  toolchain and baseline knowledge transcribed by hand
- `implement-run`/`repair-run`: a repository that had to be re-scouted drops any inherited
  baseline — `baselineText()` matches by command string, so a baseline from a different scout
  report silently stops covering commands it never named
- `implement-run`/`repair-run`: every validation label carries the unit (`<repo>:<branch>`), not
  just the repository, and a review skill's own colon is neutralised in the lens segment
- `build-spec`: step 3 names validation as the step that repairs the spec, not only the one that
  counts its defects — a verdict listing no edits on a spec that had findings is called out as such
- `write-spec`: the three input paths arrive through `$ARGUMENTS`; the `arguments:` frontmatter key
  it declared them under is not a skill field and never substituted anything
- `validate-spec`: one hand-up batch per pass — nothing outstanding when it goes, and steps 3–5
  return there only because an answer opened a new fact, never because a lookup had not finished
- `split-to-tasks`: the `branch-base` root may be a branch the checkout already carries the spec's
  commits on — that is the step-6 question, not a coverage failure that aborts an authorised split
- `split-to-tasks`: a target directory holding task files is always a question, a re-split of the
  same spec included, because implementation writes its state into those files
- `split-to-tasks`: each rendering fork gets an exclusive territory, naming what belongs to the
  other agents and writing nothing outside its own list
- `implement-run`/`repair-run`: the branch's final gate sets the task files to `done` itself and
  confirms it in its result — a separate marking agent per branch spent its whole budget booting to
  edit one frontmatter line; `tasksDir` is no longer an argument, the files are passed by path
