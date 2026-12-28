---
title: How it works
description: Which lenses run on a change, what a scanner does, how the findings are re-graded into one report, and how the apply menu is cut.
group: concepts
sidebar:
  order: 3
---

This page follows one review from the changed files to the apply menu.
It's for readers who want to know why a lens ran or didn't, why a finding got its severity, or why a fix landed in one menu option and not another.
For running a review, see the [start-cr guide](/plugins/code-review/start-cr/).

## The flow

The review settles everything that is the same for every lens once, then fans out, then brings the results back to one place:

```mermaid
flowchart LR
  Scope[Resolve scope] --> Conv[Read conventions]
  Conv --> Set[Active lens set]
  Set --> S1[Scanner: lens 1]
  Set --> S2[Scanner: lens 2]
  Set --> SN[Scanner: lens N]
  S1 --> Merge[Merge and re-grade]
  S2 --> Merge
  SN --> Merge
  Merge --> Report[One report]
  Report --> Menu[Apply menu]
```

Figure 1. One review, from the changed files to the apply menu

1. **Resolve scope.** The file list is computed once, and every scanner gets a slice of that same list.
2. **Read conventions.** Your project's rules are read once into one note that every scanner receives.
3. **Active lens set.** The input decides which lenses run. You never pick them.
4. **Scan.** One scanner agent per active lens judges the change in parallel and writes its findings to a file.
5. **Merge and re-grade.** The orchestrator collects every lens file, dedups, re-grades severity against one table and renders one report.
6. **Apply menu.** One question offers the fixes cut by risk, and asks how to commit them.

## The lenses

A lens is one cluster of written rules.
There are fourteen: nine run on any change of code, four depend on the input, and one depends on the project.

| Lens | Runs | Looks for |
|---|---|---|
| comments | always | Comments that narrate the code, cite tickets or other files, contradict or outlive the code, excuse a shortcut, hold a decision that belongs in an ADR, or are missing where a decision needs explaining. |
| readability | always | Nesting a guard clause would flatten, unnamed magic values, functions doing several jobs, helpers out of reading order. |
| naming & module | always | Names that hide intent, queries that change state, imports pointing the wrong way, helpers that duplicate one the repository already has. |
| objects & patterns | always, except on infrastructure code or style sheets alone | Half-built objects, exposed internal collections, methods on the wrong object, repeated type switches. |
| simplicity & types | always | Duplication that collapses into one shape, code longer than its idea, needless casts, dead code. |
| tests | test or source files in the change, style sheets aside | Tests that shouldn't exist or that the change made obsolete, tests that mirror the implementation or duplicate another, scenario names that narrate calls, tests that don't check what their name claims or would pass with the new decision reverted, and a security or contract guarantee, rollback path or spec criterion no test reaches. |
| correctness | always | Conditions that pick the wrong branch, unhandled cases, off-by-one bounds, swallowed errors, races, broken call contracts, computations that return the wrong value. |
| regressions | the change modifies or deletes a file, not only adds new ones | Behavior the removed lines held that the new code drops (a guard, an error status, an accepted input, a side effect, a default), and unchanged callers of a modified function, component or route that now break, read one hop out. |
| security | always | Secrets in source, injection, missing access checks, unvalidated input, insecure settings, widened access, in code, policies and CI workflows. |
| coherence | always | Two artifacts that describe the same thing differently: docs, contracts, committed generated clients, migrations or config that disagree with the code, docs the change never touched that still name what it removed, a behaviour change with no changeset where the repo uses Changesets, or code that breaks a rule an accepted ADR or `CONTEXT.md` states. |
| assumptions | always | Code relying on library, runtime, CI or platform behavior that the installed source or the locked version contradicts, and test doubles the real dependency wouldn't match. |
| performance | executable source in the change | N+1 calls, parallel calls with no concurrency cap against a rate-limited service, unbounded fetches, blocking calls on async paths, wasted React renders, queries on unindexed columns. |
| spec | a spec is named | Spec lines nothing implements, implemented wrongly or only partly, behavior the spec never asked for, and spec lines still describing what an approved departure replaced. |
| hookify | the project has hookify rules | Added lines that the project's own [hookify](/plugins/hookify/) `file` rules would have warned about or blocked, replayed over the diff. |

Table 1. The fourteen lenses and when each runs

### How the input gates them

- **tests** runs when the change has a test or source file other than a style sheet. It reads both kinds, since a source change can leave an old test pointless or a new guarantee untested.
- **regressions** runs when the change modifies or deletes a file. It is off when every judged file was added, because a new file has no removed lines and no existing callers.
- **performance** runs when the change has executable source. Tests, test helpers, infrastructure code, style sheets, `.sh` files and `*.config.*` modules don't count.
- **spec** runs when `--spec` names a readable local file, or when you accept the spec the review found in the change.
- **hookify** runs when the checkout's `.claude/` folder holds hookify rule files (`hookify.*.rule.md` or `hookify.*.local.md`) with at least one enabled rule for file edits. A `block` rule's finding is `high`; any other rule's is `medium`.
- **objects & patterns** is off when the change has only infrastructure code or style sheets, because its rules have no counterpart there.
- **A lens with no files of its own is off.** A change of access policies only runs security, assumptions and coherence. A change of documents, changesets or config data only runs coherence, which reads the code each claim describes from the repository.

Each of these lenses still runs alongside spec when a spec is active.

### How change types narrow them

With the `decision_backend` [option](/plugins/code-review/reference/#plugin-options) set, a decision model types each changed source file before the lenses start.
It reads the file's path, diff and first 60 lines.
A lens then skips the source files whose type its rules can't judge:

| Lens | Skips source files typed |
|---|---|
| correctness, regressions, security, assumptions | presentation-only: a diff of markup, styling or text that adds no raw-HTML output |
| performance | tooling (build, lint and test config, dev scripts, codegen), presentation-only |
| objects & patterns | migrations |

Table 2. Which lens skips which change type

A file is skipped only on a confident answer.
A file the model is unsure about, or couldn't answer for, goes to every lens as before.
UI, server and database types never skip a file.
A lens left with no files is off, and the tally names the types that emptied it.
The report's tally counts the lenses that ran (`Lenses: L of 14`) and names every lens that didn't, with its reason.

### What each lens reads

Every judged file gets a kind: `source`, `test`, `iac` or `policy`.
Tests get every lens except performance.
HTML, Svelte and Astro files count as source.
Style sheets (`.css`, `.scss`, `.sass`, `.less`) do too, but tests, objects & patterns and performance leave them out.
Access policies (`*.rego`, `*.cedar`, Cerbos and Kubernetes RBAC manifests, IAM policy files), `CODEOWNERS` and CI workflow files go to security, assumptions, coherence and spec only.
Deleted files go only to regressions, tests, coherence, security and spec, which judge a removal; a lens left with deleted files alone is off.

JSON, lockfiles, generated or minified files, Markdown, `.txt`, `.sql`, `.prisma` and static config such as `.yaml`, `.toml`, `.ini` and `.env` are skipped and listed on the report's `Skipped` line.
A file type the review doesn't know is skipped too, with the reason `unlisted type`.
Two lenses read them anyway:

- **coherence** reads every skipped file except [dismissals](/plugins/code-review/start-cr/#dismiss-a-finding), lockfiles, generated output and real `.env` files, because a README, a migration or a compose file is one side of the disagreements it looks for.
- **spec** maps the spec against every changed file but dismissals, skipped ones included, because a workflow or a manifest is often what a spec line describes.

A real `.env` file is never read.
Both lenses only search it for key names, never values.

## One scanner per lens

Each active lens runs as its own `code-review:scanner` agent.
The scanner invokes the `cr-scan` skill, reads its lens's rules file, judges the change, and writes its output to `<lens>.md` in the review's context directory.

- **It sees only what the review set up.** The scanner loads no `CLAUDE.md`. Your project's conventions reach it as `conventions.md`, the same note for every lens.
- **It has only the tools a lens needs:** Skill, Read, Grep, Glob, Bash and Write. It edits nothing in the checkout and starts no agents.
- **It runs on your session's model.** `start-cr` passes no model to its scanners.
- **It passes doubt on instead of dropping it.** Three side channels carry what a scanner can't settle alone: a `HANDOFF` for a problem another lens owns, a `CANDIDATES` entry when the rule fit is unsure, and a `(verify)` mark when the fact itself needs checking.

Separate scanners are the point.
Each reads the change on its own, so when several land on the same code, that agreement means something.

### How it reads a large change

A tool call returns only so much text, and a long diff can lose its middle without a word.
So the review first cuts the change into numbered parts of at most 24,000 bytes, and each lens reads every part that holds one of its files.

Each part ends with a random receipt code, which the scanner copies into its output.
A script compares the codes before the merge, and the report's `Tally` gives the result: `Lines: 3,410 of 3,410 changed lines read by every lens that owns them`.
A scanner that missed a part goes back to read it. If it still falls short, the `Tally` names that lens as partial.

A receipt shows that the end of a part reached the scanner, not how closely it read the lines.
The scripts need `node`. Without it, scanners read the diff file by file and the `Tally` says `not measured`.

### How it knows what is new

After each report the review saves one small file for the branch: a hash of every file's change, which lenses read it, and the findings still open.
The next review hashes the change again. A file is new for a lens when its hash differs or that lens did not read it to the end last time.

The hash leaves out line numbers and commit IDs, so a rebase changes nothing, and neither does committing work the review saw uncommitted.
All worktrees of a repository share the history. A pull request reviewed with `--pr` has its own.
Without `node` no history is kept and every review covers everything.

## Conventions suppress, standards generate

Before any lens runs, the review reads your project's own rules.
They come in two kinds:

- **Files that only remove findings:** `CLAUDE.md` and `AGENTS.md` (at the root and in every directory down to the reviewed file), `CONTRIBUTING.md`, `.cursor/rules` and `.claude/rules/*.md`. When one documents a style, the review stops flagging it. The one exception is an explicit rule about what the project tests and at which level: the tests lens may flag a new test that falls outside it.
- **Files that create findings:** `CODING_STANDARDS.md` at the repository root, and a gitignored `CODING_STANDARDS.local.md` beside it. An explicit rule in them becomes a `standards` finding that quotes it.

Decision records create findings too.
The coherence lens flags code that breaks a rule an accepted ADR, `CONTEXT.md` or a decision document in the change states.
The [reference](/plugins/code-review/reference/#project-files-the-review-reads) has the full rules.

## Central re-grading

The scanners judge the code; the orchestrator decides what survives.
It merges the lens files through these checks:

1. **Check that every lens delivered.** A missing lens file, a file with no `Lens:` header, or one that presents itself as a partial list counts as a lens that didn't report. The review runs that lens again, and never merges around the gap.
2. **Set aside what was dismissed.** A finding that matches one you [dismissed](/plugins/code-review/start-cr/#dismiss-a-finding) goes to `Not flagged`. Only this step reads the dismissals.
3. **Dedup.** When two findings point at the same code, from any lenses, each is re-graded first, then the one whose rule grades highest survives.
4. **Count convergence.** A finding several lenses reached on their own leads its file. Convergence raises confidence and order, never severity.
5. **Route every handoff and candidate.** Each one becomes a graded finding, merges into one, or is cleared in `Not flagged` with a reason.
6. **Resolve every `(verify)` mark** by reading the code. A refuted finding is dropped and noted.
7. **Re-grade every severity** against one master table of 79 rules. A scanner's grade is a first pass; the table's row is the one that ships.
8. **Judge the fix, not only the finding.** A fix that would change what callers observe, contradict another fix, or create the next finding is moved to the structural walk or to report only.

In `correctness`, `regressions`, `security`, `coherence` and `assumptions`, a finding is cleared only on a quoted line that refutes it, never on "it matches an existing pattern".
Your own dismissal clears it too, except in `security`.
One the merge can neither confirm nor refute stays in the report as a report-only bullet marked `(unconfirmed — …)`.

Step 5 is published as one counted line above the report, for example `Reconciliation: 3 handoffs + 2 candidates → 2 merged · 1 own bullet · 0 boy-scout · 2 Not flagged; 0 primary dropped · 1 passed on`.
The numbers must add up, so an entry that went missing shows.

## What your CI scanners said

When a GitHub workflow of the project runs Gitleaks, zizmor or OSV-Scanner, the report lists what that run found in the changed files, under `Static scanners`.
The review runs none of them. It asks `gh` for code scanning alerts, then for a SARIF artifact of the run on the reviewed commit, then for the outcome of the job.

The block is for reading: its hits are not findings and the apply menu does not offer them.
A hit on the same code as a `security` finding confirms that finding.
A result for an older commit is marked as such, and a scanner whose results can't be read is listed as skipped with the reason.
The merge fetches the results after every lens delivered, so no lens is led by them.

A Gitleaks result can quote the secret it found, so only the rule, severity, path and line are kept.

## One apply menu

Every kept finding gets one risk class for its fix: `safe`, `structural` or `report-only`.
The apply menu offers those classes as its options, at most four, and only those that have findings:

- **Safe fixes** are mechanical and easy to check by eye. A fix that changes a signature, edits a second file, creates a module or adds an import is never safe.
- **Structural fixes** move or remove code. You walk them one at a time, and each needs its own yes, unless the [decision model](/plugins/code-review/start-cr/#let-a-model-answer-walk-questions) settles it.
- **Security fixes are never safe.** However small, they change behavior at a boundary.
- **Spec findings are report only.** A missing requirement is work to do, not an edit. The exception is a verified wrong implementation that one edit fixes.
- **An unconfirmed finding is report only**, and never takes the headline.
- **Some coherence and assumptions fixes are report only**, wherever the side the fix would rewrite may be the right one, or the fix lives outside the repository, such as a dependency bump.

With `--auto` or `--fullAuto` the same classes decide [what is applied without the menu](/plugins/code-review/start-cr/#apply-fixes-without-the-menu).

Before the first edit, the report and your selection go to a file in the session's scratch directory, so a long walk survives a context compaction.

## What stays on disk

| Path | What it holds |
|---|---|
| context directory, in the session's scratch directory | `scope.json` (files, kinds, base, lens set), `conventions.md`, `standards.md`, the change in `parts/` with its index `parts.json`, and one `<lens>.md` per scanner. With a review history also `digests.json` and `earlier.json`. The dismissals that count are in `dismissed.json`, and the ones you add in `dismiss.json`. What your CI scanners found is in `ci-scanners.json`. |
| `cr-report.md`, in the context directory | The rendered report, your selection and a mark on each fix as it lands. |
| `<repo>.worktrees/cr-pr-<number>` | With `--pr`, when your checkout isn't at the pull request's head. Remove it with `git worktree remove`. |
| `<repo>.worktrees/cr-stack-<commit>` | With `--stack`, when your checkout isn't at the top of the stack or has uncommitted changes. Remove it the same way. |
| draft review file | In reviewer mode, the request body for the GitHub review, kept when you choose not to post it. |
| `~/.cache/code-review/<repo>-<hash>/<branch>.json` | What the last review of the branch read and left open: the findings with their text, and hashes instead of the code. A file unused for 60 days is deleted. |
| `.ai/code-review/dismissed/<file>-<rule>.md` | One finding you dismissed: its rule, the first line of its code, a hash of all of it, your name, your reason and the date to look at it again. Meant to be committed. |

Table 3. What a review leaves behind

Nothing else is written, and nothing is committed unless you chose a commit mode or turned on auto mode.

## Next steps

- [Run a review with `/code-review:start-cr`](/plugins/code-review/start-cr/).
- Look up arguments and the headless steps in the [reference](/plugins/code-review/reference/).
