# code-review

Merged review plugin: one orchestrator fans out parallel scanners over a change,
each scanner judging a fixed rule subset; findings are merged into one report.

## Language

**Orchestrator (`start-cr`)**:
The plugin's command (`commands/start-cr.md`) — explicitly invoked, never auto-triggered — that resolves scope once, resolves the Active lens set, dispatches its Scanners in parallel, and merges their findings into a single report.
_Avoid_: runner, coordinator, code-review (that is the plugin, not the command)

**Scanner**:
One parallel review subagent running exactly one Lens — the `code-review:scanner` agent running the `cr-scan` skill over a context directory.
_Avoid_: role, reviewer, worker

**Lens**:
One of the fourteen rule clusters: comments (`R1`–`R14`), readability, naming & module, objects & patterns, simplicity & types, tests, correctness, regressions, security, coherence, assumptions, performance, spec, hookify. Nine sit beyond the craft five: tests (on when test or source files other than style sheets are in scope), correctness, security, coherence and assumptions (always on), regressions (on unless every file was added), and three gated ones — performance (executable source files in scope), spec (a spec file named — `--spec <path>`, or the one the diff carries, accepted by the user), hookify (hookify rule files in the checkout's `.claude/`). Comments is a Lens like any other, not a special case. No Lens has a standalone skill: every one runs through a Scanner.
_Avoid_: theme, dimension

**Rules file**:
The single source of truth for one Lens's rule text: `references/rules/<lens>.md`, named after the lens with no numeric prefix (`comments.md`, `readability.md`, `naming-module.md`, `objects-patterns.md`, `simplicity-types.md`, `tests.md`, `correctness.md`, `regressions.md`, `security.md`, `coherence.md`, `assumptions.md`, `performance.md`, `spec.md`, `hookify.md`).

**External review**:
A review by a model outside the plugin that rides the Lens-file channel without being a Lens. There are two, independent of each other: the Codex review (OpenAI Codex, gated by the `collegium_run` option) and the omp review (the omp harness on the providers Collegium maps for it, gated by `omp_run`), both run through the collegium plugin and gated as well by the Collegium tools being present, never by the input. Each has its own entry in `lenses.active` (`codex`, `omp`), its own Scanner (`cr-scan --lens <id>`) and writes `<id>.md`, but stays outside `Lenses: L of A`. A delivered one is named in the Tally's `External review` clause; a failed, timed-out or absent one is `skipped: <id> — <reason>` there and never an undelivered Lens; one the user switched off (`never`, or `ask` answered No) leaves no entry and nothing in the Tally. Its Findings that land on a Claude Lens's code, or on the other external review's, count as independent convergence.
_Avoid_: Codex lens, fourteenth lens; Codex adapter (that runs the plugin itself under the Codex CLI, where the External review does not exist)

**Codex adapter**:
A skill under `codex/skills/<name>/` that the OpenAI Codex CLI loads in place of the Claude Code skill or command of the same name. It reads `codex/host.md`, the mapping from Claude Code mechanics to Codex ones, then follows the canonical body unchanged; no lens rule lives in an adapter.
_Avoid_: port, Codex fork (nothing is copied)

**Family**:
One of the sixteen stable top-level labels in the quality vocabulary: `readability`, `tests`, `naming`, `module`, `objects`, `patterns`, `simplicity`, `correctness`, `regressions`, `security`, `coherence`, `assumptions`, `performance`, `spec`, `standards`, and `hookify`. Fourteen are fixed by the plugin; `standards` and `hookify` are repo-defined (their rules come from the Standards file and the Hookify rule files).

**Rule**:
A specific sub-tag under a Family — one of the 79 fixed rules across the fourteen plugin-defined Families, a repo-defined `standards` rule whose slug derives from the quoted rule, or a `hookify` rule named by its rule file's `name` — or one of the comment rules `R1`–`R14`.

**Finding**:
The quality-side unit of output: `family` · rule · severity · lines → fix.

**Verdict**:
The comment-side unit of output: per-comment KEEP / REMOVE / REWRITE / MOVE / ADD. `ADD` is the only verdict with no existing comment to quote — an R2 *missing WHY* to write at non-obvious code.

**Candidate**:
A site a Scanner confirmed and owns, but whose rule fit or calibration it could not settle. It travels in the Scanner's `CANDIDATES` block and the Orchestrator decides it — promoting it to a graded Finding or clearing it into `Not flagged`. Distinct from `(verify)` (the *fact* is unconfirmable) and `HANDOFF` (another Lens's family owns it); the three are never used interchangeably.
_Avoid_: maybe-finding, soft finding, low-confidence finding

**Standards file**:
The root pair `CODING_STANDARDS.md` + `CODING_STANDARDS.local.md`, read together under LAYER semantics — both apply, `.local` wins per statement on conflict — and only at the repository root. Unlike every other convention file, a Standards file **generates** `standards` Findings from its explicit, quotable rules; vague prose in it generates nothing.
_Avoid_: style guide, conventions file (a conventions file — `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`, `.claude/rules`, `.cursor/rules` — only suppresses)

**Hookify rule files**:
The checkout's own `.claude/hookify.*.local.md` and `.claude/hookify.*.rule.md`, the rules the hookify plugin's hooks enforce on every edit. Like a Standards file they **generate** Findings — `hookify` Findings, from each enabled `file` or `all` rule replayed over the diff — and their presence is what activates the hookify Lens. `~/.claude/` rules are personal and never count.
_Avoid_: hookify config, hooks (the hooks are the plugin's runtime; the files are the rules)

**Change part**:
One numbered file under the context directory's `parts/`, a slice of the change small enough for one read. `scripts/change_parts.mjs` cuts them; each active Lens lists the numbers it reads in `scope.json`. A file no part carries (a real env file, a binary, a lockfile only `spec` reads) is under `outside_parts` with its reason.
_Avoid_: chunk, batch, slice

**Receipt**:
The random code on a Change part's last line. A Scanner copies it into the `Receipts:` line of its output, and `scripts/check_coverage.mjs` compares it with `parts.json`. It proves that the end of the part reached the Scanner, never that the Scanner weighed every line.
_Avoid_: checksum, token

**Coverage**:
How many changed lines a Lens received, out of those in its own files, measured from Receipts. A line too long to show whole counts as received, and its file is listed as `cut`; a file under `outside_parts` is in neither number. The Tally's `Lines:` clause counts the lines read by every Lens that owns them. Without `node` it reads `not measured`, and a Scanner's own `files judged` is a claim, not Coverage.
_Avoid_: test coverage

**Review history**:
What the last review of a branch left for the next one, one file per branch outside the repository: each file's change digest, the Lenses that read it whole, the open Findings with hashes of the lines they cite, and a hash of each Dismissal this user recorded or renewed on the branch. `scripts/review_state.mjs` writes it after the report and `scripts/dismissals.mjs` adds the Dismissals; a review of named paths keeps none.
_Avoid_: cache, baseline

**New file**:
In a review of what changed, a file whose change digest differs from the Review history's, or one a Lens has not read whole. New is decided per Lens. The digest leaves out line numbers and commit ids. The rest of a Lens's list becomes its `context_files`: evidence, not judged again.
_Avoid_: added file (that is status `A`), changed file

**Earlier finding**:
A Finding or Verdict the last review left open. It stays in the report, ending `(from <date>)`, until the merge reads the code and sees it fixed; no Lens has to raise it again.
_Avoid_: stale finding, carried-over finding

**Dismissal**:
A user's decision, with their reason, to leave a Finding as it is: one committed file in `.ai/code-review/dismissed/`, named `<file>-<rule>.md`, whose name is its id. Only the merge reads it, from the base commit (in a stack, from where the stack leaves the trunk), or from the checkout when this user recorded or renewed it on this branch or on a Layer below, with `--stack` on any Layer. It never holds for `security`, `spec` or a rule named after a secret, and in `correctness`, `regressions`, `coherence` and `assumptions` only while the cited code is unchanged. A Finding left unselected in the apply menu is not a Dismissal.
_Avoid_: suppression, ignore list, accepted risk

**CI scanner**:
Gitleaks, zizmor or OSV-Scanner, when a workflow of the reviewed project runs it. `scripts/ci_scanners.mjs` reads its result for the reviewed commit once every Lens delivered, and keeps only rule, severity, path and line, because a Gitleaks report can quote the secret. Its hits stand in the `Static scanners` block and are no Findings; one on the same code as a `security` Finding confirms it.
_Avoid_: Scanner (that is the agent that judges a Lens), linter, audit

**Layer**:
One branch of a stack: what it adds to the branch it was cut from, up to its own head. `stack` in `scope.json` lists the Layers `below` and `above` the reviewed one, each with its `base` and `head` commit, and the `source` that named them (`gh-stack`, `pull-requests` or `ancestry`). A review covers one Layer, everything from the trunk up to it, or with `--stack` the whole stack: then `stack.whole` is `true`, `current` is the top, `checked_out` names the Layer the user stands on, and each Finding is assigned to the Layer that introduced its lines. A branch that stands alone on its trunk has no `stack`.
_Avoid_: parent branch (that is the Layer below), slice, stage

**Change type**:
What a decision model says a changed `source` file is, through the mod tool `change_types`: `frontend`, `backend` or `database` (area types, recorded and never excluding anything), or the narrowing types `tooling`, `migration` and `presentation-only`, which take the file away from the lenses whose rules cannot judge it (`references/review-setup.md`). It runs only when the user set a decision backend; an uncertain or failed answer gives no type and narrows nothing. Distinct from a file's kind, which the path decides.
_Avoid_: file kind (that is `source | test | iac | policy`), category, area

**Active lens set**:
The N Lenses (up to 14) that Step 2b of **start-cr** resolves for one run: the five craft Lenses, tests when test or source files other than style sheets are in scope, correctness, security, coherence and assumptions always, regressions unless every file was added — objects & patterns except over a list of `iac` files and style sheets alone, and each needs files of its own, so a change of policy files only runs security, assumptions and coherence, and a change whose every file is skipped (documents, changesets, config data) runs coherence alone, each plus spec and hookify when they are active — performance when the source-kind subset of the resolved files (minus `.sh`, style sheets and `*.config.*`) is non-empty, spec when a spec file was named, hookify when the checkout carries Hookify rule files with an enabled `file` or `all` rule; with Change types, a Lens whose every file a narrowing type took away is inactive too. The report's `Lenses: L of 14` line records it, naming every inactive Lens with its reason.
_Avoid_: lens selection (the user never picks), enabled lenses

**Apply level**:
What decides which fixes the **start-cr** apply phase makes: `off` (the menu asks), `standard` (`--auto`: the fixes safe enough to batch) or `full` (`--fullAuto`: every fix that is not report-only). A flag beats the `auto_apply` option. *Auto mode* is any level but `off`. The commit mode is separate: the `commit_mode` option holds at every level.
_Avoid_: headless (a headless caller drives `cr-prepare`, `cr-scan` and `cr-merge` and applies nothing through them)

## Relationships

- **start-cr** fans out to the **Active lens set** — up to 14 **Scanners**, one per active **Lens**
- Every **Lens** has exactly one **Rules file**; the Scanner is its only reader
- Conventions suppress, **Standards files** generate: a convention file turns a would-be **Finding** into a non-finding, a **Standards file** produces `standards` **Findings**
- Every **Scanner** reads the **Standards file** pair and raises `standards` **Findings** only inside its own Lens's subject
- Only the **hookify** Lens reads the **Hookify rule files**; a rule's `action` sets the severity (`block` high, otherwise medium)
- No **Lens** has a standalone skill; a single-lens run is `cr-scan` with one `--lens`
- **coherence** also reads the skipped files (documents, config data, migrations), never Dismissals, lockfiles, generated output or real `.env*` files (templates such as `.env.example` stay; a real one is Grepped for key names only); **assumptions** reads the installed dependency source and lockfile as evidence, never as files it judges
- An accepted ADR, `CONTEXT.md` or a decision document in the diff generates `coherence` · invariant-breach **Findings**; `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md` and `.claude/rules` never generate a graded **Finding**; a behavioural invariant a `CLAUDE.md` or `AGENTS.md` states about the code beside it, broken by the diff, becomes a `coherence` **Candidate** the merge decides
- A **Scanner** returns **Findings**/**Verdicts** only; the **Orchestrator** merges, dedups, and re-grades severity centrally
- A **Scanner** detects; the **Orchestrator** filters. Uncertainty travels as a **Candidate** rather than being dropped at detection, so the filter decides it with the whole review in view
- The **start-cr** report groups by **file**, not by Scanner; **Findings** and **Verdicts** keep their own vocabularies side by side (no severity↔verdict mapping)

## Example dialogue

> **Dev:** "Can I run just the comment **Scanner**?"
> **Domain expert:** "No — **start-cr** always runs its whole **Active lens set**; a **Scanner** is its internal unit of fan-out, not a user-facing switch. The set is decided by the change and by whether a spec file is named, never by picking lenses."

## Flagged ambiguities

- "scanner" was earlier sketched as 3 thematic groups (words / structure / reuse) — resolved: a Scanner is lens-granular; the first release had 5 Lenses, matching quality-review's existing fan-out lenses plus comments, and the Active lens set now spans 12.
- the hookify plugin once shipped its own diff-review skill (`review-changes`) — resolved: it became the gated `hookify` Lens, so a project's hookify rules are judged inside the one review, merged and re-graded with every other Finding, instead of in a second report.
- comments was earlier sketched as a special case beside the 4 quality lenses — resolved: comments is an equal Lens with its own Rules file.
- architecture, structural, and code-smell reviews were proposed as three more Scanners — resolved: folded into existing Lenses (four `module` rules, three `objects` rules, flag bullets on `composed-method`, `intent-name`, `dead-code`) because their rules overlapped the existing families by roughly 80%.
- middle-man, needless-indirection, and pass-through were proposed as three rules — resolved: one rule, `module` · pass-through, absorbs all three.
- a `critical` severity was proposed for security — resolved: severity stays `high | medium | nit`; a `security` or `spec` Finding is never `nit`.
- a `types` Family (Primitive Obsession, explicit type boundaries) was proposed — resolved: not added; type concerns stay under `simplicity` · needless-cast and the language-applicability rules.
- cross-artifact drift and false beliefs about dependencies were proposed as two more Lenses, against the folding of architecture, structural and code-smell reviews — resolved: `coherence` and `assumptions` became Lenses because each needs evidence no other Lens reads (two artifacts quoted against each other; installed dependency source pinned by the lockfile). Their seams have one owner each: sides the type checker connects are `correctness` · contract-mismatch, others `coherence` · contract-drift; comment text in a source file is `comments` R9, any other prose `doc-drift`, the active spec `spec`'s alone; import arrows stay `module` · dependency-direction and `CODING_STANDARDS` rules `standards`; wider trust or a missing authorization check is `security`; a setup/teardown pair inside one function is `patterns` · execute-around, one missing across units `missing-counterpart`; missing handling for a declared outcome is `correctness`, a false belief about third-party, runtime or platform internals `assumptions`; a test name claiming an unchecked boundary is `tests` · test-fidelity, a weak boundary its tests miss `tests` · mutation-gap.
- the Code Auditor patterns (async `forEach`, fire-and-forget promises, unguarded `JSON.parse`, unchecked HTTP status, missing timeouts and the rest) were proposed as a Lens — resolved: Flag conditions on the existing `correctness` rules, each still needing its input and outcome.
- logic bugs were first left out of scope (the bundled `/code-review` hunts bugs) — resolved: Scanners kept handing them off under invented families with no row to grade them on, so a `correctness` Lens owns them, always on, never `nit`. A HANDOFF names one of the fixed Families, never a new one.
- `over-complex` once covered both duplication and a single long site — resolved: duplicated logic stays `over-complex` (high); duplication with no logic to drift (test cases, a one-line expression, a restated declaration) is `shallow-duplication` (medium); a single site longer than its idea is `verbose` (nit).
- `dead-code` and `full-construction` once graded every case `high` — resolved: an unused export or return field and a redundant fallback are `dead-code-surface` (medium), and a complete object exposing its layout is `exposed-representation` (medium); an unreachable branch, an unread binding and a half-initialised object stay `high`.
