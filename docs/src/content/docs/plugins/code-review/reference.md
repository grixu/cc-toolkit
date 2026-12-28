---
title: Reference
description: The arguments of /code-review:start-cr, the project files it reads, the report's vocabulary, and the headless steps workflows drive.
group: reference
sidebar:
  order: 4
---

## Arguments of start-cr

`/code-review:start-cr [paths...] [--base <branch>] [--spec <path>] [--pr <number>] [--stack] [--since-last | --all] [--auto | --fullAuto]`

| Argument | What it does |
|---|---|
| `paths...` | Reviews these files or directories in full instead of the branch diff. |
| `--base <branch>` | Measures the change against this branch. Without it: the upstream branch, `origin/main`, `origin/master`, `main`, then `master`. On a branch cut from another open branch the review [asks](/plugins/code-review/start-cr/#review-one-layer-of-a-stack) whether to start there or at the trunk. |
| `--spec <path>` | Adds the spec lens for a local spec file. A URL or a ticket ID is not accepted; the review asks for a local path. |
| `--pr <number>` | Reviews a GitHub pull request's head against its base, using `gh`. Takes no paths and no `--base`. |
| `--stack` | Reviews [the whole stack](/plugins/code-review/start-cr/#review-a-whole-stack) the branch belongs to, from the trunk to its top. Takes no paths and no `--base`. |
| `--since-last` | When the branch was reviewed before, covers only what changed since then, without asking. |
| `--all` | Covers everything, without asking. |
| `--auto` | Applies the safe fixes without the menu and lists the rest. |
| `--fullAuto` | Also applies the structural, security and correctness fixes. Wins when both flags are given. |

Table 1. Arguments of `/code-review:start-cr`

`/code-review:dismissals [id...]` lists the [dismissed findings](/plugins/code-review/start-cr/#dismiss-a-finding), all or the named ones, and asks which to renew or delete.

There is no argument to pick lenses.
The change and the spec decide which run; see [How it works](/plugins/code-review/how-it-works/#the-lenses).

## Requirements

| Requirement | Why |
|---|---|
| `git` | The change is read from git. |
| `python3` | The bundled `get_changes.py` script finds the changed files and resolves the base. |
| `node` | Optional. Cuts the change into parts, measures how much of it each lens read, keeps the review history, reads the dismissed findings, recognises a stack of branches and reads the results of your CI scanners. Without it the `Tally` says `Lines: not measured`, every review covers everything, dismissed findings come back and `Static scanners` is missing. |
| `Agent` tool | Each lens runs as its own sub-agent. Without it, `start-cr` says so before doing anything. |
| `gh` | Only for `--pr`, to detect that the current branch is someone else's open pull request, to find the pull requests of a stack, and to read the results of Gitleaks, zizmor or OSV-Scanner when your workflows run them. |

Table 2. What the review needs

## Project files the review reads

### Files that create findings

`CODING_STANDARDS.md` at the repository root, and `CODING_STANDARDS.local.md` beside it, apply together.
Where they disagree, the `.local` file wins for that statement.
Keep the `.local` file out of git; a tracked one is named on the report's `Conventions` line.
Only the pair at the root counts.

An explicit rule, such as "Domain services MUST NOT import from `infra/`", becomes a `standards` finding that quotes it.
Its severity follows the rule's keyword:

| Keyword | Severity |
|---|---|
| MUST, MUST NOT, NEVER, ALWAYS | `high` |
| SHOULD, or no keyword | `medium` |
| MAY, prefer, consider | `nit` |

Table 3. Severity of a `standards` finding

Vague prose, such as "write clean code", creates nothing.
Rules about formatting, whitespace, import order and quotes are skipped when a formatter or linter config sits at the repository root, because the tool enforces them.
The review checks for `.prettierrc*`, `biome.json`, `eslint.config.*`, `.eslintrc*`, `.editorconfig`, `ruff.toml` or a `[tool.ruff]` table in `pyproject.toml`, `.golangci.yml`, `rustfmt.toml`, `phpcs.xml` and `.php-cs-fixer*`.

An accepted ADR, `CONTEXT.md` or a decision document in the change also creates findings: the coherence lens flags code that breaks a rule it states.

### Files that only remove findings

`CLAUDE.md` and `AGENTS.md` (at the root and in every directory down to the reviewed file), `CONTRIBUTING.md`, `.cursor/rules` and `.claude/rules/*.md`.
When one of them documents a style, the review stops flagging it.
When two project files disagree, the more specific one wins, and the report names the conflict on its `Conventions` line.
One exception: a `CLAUDE.md` or `AGENTS.md` sentence about how the code beside it behaves at runtime, such as "fails open", that the change breaks reaches the merge as a candidate, never as a graded finding on its own.

An explicit test-scope rule in any of these files, such as "no unit specs for components", is the one convention that creates findings.
The review quotes it whole, and only the tests lens may raise `unwarranted-test` from it, against a new test the rule says the project doesn't write.
For every other lens it only removes findings.

## Report vocabulary

| Shape | Example |
|---|---|
| Code finding: `` `family` · rule · severity · lines — problem → fix `` | `` `readability` · magic-literal · medium · L22 `` |
| Comment verdict: `` `comments` · R1–R14 · verdict · line — problem → fix `` | `` `comments` · R2 · ADD · L44 `` |

Table 4. The two finding shapes

- **Families:** `readability`, `tests`, `naming`, `module`, `objects`, `patterns`, `simplicity`, `correctness`, `regressions`, `security`, `coherence`, `assumptions`, `performance`, `spec`, and the repository-defined `standards`.
- **Severities:** `high`, `medium`, `nit`. A `security`, `correctness`, `regressions`, `spec`, `coherence` or `assumptions` finding is `high` or `medium` only. The merge clears one of `correctness`, `regressions`, `security`, `coherence` or `assumptions` only on a quoted line that refutes it, or by your dismissal outside `security`; an unsettled one stays as a report-only bullet ending `(unconfirmed — …)`.
- **Comment verdicts:** `KEEP` (the comment stays), `REMOVE`, `REWRITE` (with the exact text), `MOVE` (to where the behavior it explains lives, or into a new ADR for a decision other code must follow) and `ADD` (a missing comment that explains a decision).
- **`(verify)`:** a fact the scanner can't confirm from what it can read, such as runtime behavior or a file outside the review. The scanners read code; the correctness, regressions, security, performance and spec lenses never run it.
- **Report blocks:** `Conventions`, `Headline`, one section per file, `Not flagged`, `Boy-scout`, `Static scanners` when your CI runs one, `Tally`, with a `Reconciliation` line above them.

## Headless steps

Three skills split `start-cr` into steps for workflows, which can't answer questions or start sub-agents of their own.
They are hidden from the `/` menu and not meant to be run by hand.
`/fd3:implement` drives them to review each branch it builds: `cr-prepare` once, `cr-scan` once per active lens, then `cr-merge`.
`start-cr` uses `cr-scan` too, through the `scanner` agent.

| Skill | Arguments | Writes |
|---|---|---|
| `code-review:cr-prepare` | `--base <ref> --out <dir> [-C <checkout>] [--spec <path> [--spec-focus <codes>]] [--since-last]` | `scope.json`, `conventions.md`, `standards.md`, `parts/`, `parts.json` |
| `code-review:cr-scan` | `--lens <lens>[,<lens>…] --context <dir>` | `<lens>.md` per lens |
| `code-review:cr-merge` | `--context <dir>` | `cr-report.md` |

Table 5. The headless steps

- **Scope:** committed changes only, against `--base`. Uncommitted work belongs to whoever has the checkout open.
- **Asks nothing, edits nothing.** Each skill writes only into the context directory and returns a closing block with a status.
- **Lens names** are the rules files' basenames: `comments`, `readability`, `naming-module`, `objects-patterns`, `simplicity-types`, `tests`, `correctness`, `regressions`, `security`, `coherence`, `assumptions`, `performance`, `spec`, `hookify`.
- **`--spec-focus "DB-1,D3"`** names, by element code or decision ID, the part of the spec the change implements. It needs `--spec`. The spec and correctness lenses judge the change against those elements first.
- **`--since-last`** limits the review to the files that changed since the last review of the branch, and saves the history for the next one. Without it these skills neither read nor write a history. `/fd3:implement` does not pass it.
- **A lens list** (`--lens comments,security`) runs the lenses one after another in one agent. It pays the start-up reading once, but later lenses read with the earlier ones in context, and their agreement doesn't count as convergence. Coherence, assumptions, tests and regressions run as their own agents on a large change. `/fd3:implement` uses one agent for all lenses on a change of at most three judged files and two parts.

| Skill | Statuses |
|---|---|
| `cr-prepare` | `ready`, `empty` (with an alternate base when the script found one), `error` |
| `cr-scan` | `scanned`, `inactive`, `error`, one block per listed lens |
| `cr-merge` | `merged`, `incomplete` (names the lenses that didn't report), `error` |

Table 6. Closing statuses

An empty change or a lens that didn't report comes back as a status, never as a clean review.
`cr-merge` returns one line per finding with its fix class, `safe`, `structural` or `report-only`, plus an `unowned` list of real problems no rule names and a `security-review` line naming the files left to Claude Code's `/security-review`.

## Files written

| File | Written by | Where |
|---|---|---|
| `scope.json`, `conventions.md`, `standards.md`, `parts/`, `parts.json` | `start-cr` or `cr-prepare` | context directory |
| `digests.json`, and `earlier.json` with the last review's open findings | `start-cr`, or `cr-prepare --since-last` | context directory |
| `<lens>.md` | each scanner, through `cr-scan` | context directory |
| `cr-report.md` | `start-cr` or `cr-merge` | context directory |
| your selection, under the report in `cr-report.md` | `start-cr`, before the apply phase | context directory |
| `<repo>-<hash>/<branch>.json`, the review history | `start-cr`, or `cr-merge` after `cr-prepare --since-last` | `$CODE_REVIEW_STATE_DIR`, else `code-review/` in `$XDG_CACHE_HOME` or `~/.cache` |
| `dismiss.json`, the findings you chose to dismiss | `start-cr`, after you answer | context directory |
| `dismissed.json`, the dismissals that apply to this review | `start-cr` or `cr-merge`, once every lens delivered | context directory |
| `ci-scanners.json`, what your CI scanners found for this commit, without messages or snippets | `start-cr` or `cr-merge`, once every lens delivered | context directory |
| `<file>-<rule>.md`, one [dismissed finding](/plugins/code-review/start-cr/#dismiss-a-finding) | `start-cr`, when you give a reason to leave a finding | `.ai/code-review/dismissed/`, or `dismissals_dir`, in the repository |
| draft review file | `start-cr` in reviewer mode | session scratch directory |
| `<repo>.worktrees/cr-pr-<number>` | `start-cr --pr`, when the checkout isn't at the head | next to the repository |
| `<repo>.worktrees/cr-stack-<commit>` | `start-cr --stack`, when the checkout isn't at the top of the stack or has uncommitted changes | next to the repository |

Table 7. Files a review writes

## Plugin options

Open the options with `/plugin configure code-review@cc-toolkit`.
The `change_types` and `apply_decision` tools are registered when a session starts, so a change takes effect in the next session.

| Option | Default | What it does |
|---|---|---|
| `auto_apply` | `off` | Which fixes `start-cr` [applies without its menu](/plugins/code-review/start-cr/#apply-fixes-without-the-menu): `off` asks, `standard` works like `--auto`, `full` like `--fullAuto`. |
| `commit_mode` | `ask` | How applied fixes are committed, with or without auto mode: `family` (one commit per finding family), `fixup`, `one`, or `none` to leave them uncommitted. `ask` asks in the menu and means `family` in an auto run. `fixup` becomes `family` on a branch with no commits of its own. |
| `dismissals_dir` | `.ai/code-review/dismissed` | Where dismissed findings are kept, as a path inside the repository. A path outside it falls back to the default. |
| `decision_backend` | `off` | The model that [types changed source files](/plugins/code-review/how-it-works/#how-change-types-narrow-them) so lenses skip what their rules can't judge, and answers [walk questions](/plugins/code-review/start-cr/#let-a-model-answer-walk-questions). `off` runs every lens on every file, asks about every fix and sends nothing anywhere. `typesafe` uses TypeSafe Jev, `gemini` uses Gemini Decision. `auto` uses Jev when `TYPESAFE_API_KEY` is set, otherwise Gemini, because Jev scored better in the evals of both decisions. |
| `typesafe_endpoint` | `https://api.typesafe.ai` | Base URL of the TypeSafe API. |
| `collegium_run` | `ask` | Adds an OpenAI Codex review through the [collegium](https://github.com/grixu/cc-toolkit/tree/main/plugins/collegium) plugin beside the lenses: `always`, `never`, or `ask` once per review. Sends the change to OpenAI. |
| `omp_run` | `ask` | Adds an omp review through Collegium the same way, on its own. Sends the change to the providers the Collegium config maps for omp, such as MiniMax, Z.ai or OpenAI. |

Table 8. Plugin options

A backend without a key is treated as off.

API keys come only from environment variables: `TYPESAFE_API_KEY`, and `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY`. Export them before you start `claude`, for example in your shell profile.
A Gemini key needs access to `gemini-decision-2`.

## Limits

- **It isn't a security audit.** The security lens doesn't scan dependencies, `.env` files, lockfiles or action pinning. Run Claude Code's `/security-review` for those. If your CI runs a scanner, the report [lists its results](/plugins/code-review/how-it-works/#what-your-ci-scanners-said).
- **The rules are written mostly for JavaScript and TypeScript**, and for imperative and object-oriented code. A rule with no counterpart in a language is cleared, not forced.
- **The assumptions lens reads installed dependencies.** In a checkout without them, it uses the main worktree's install when the lockfile pins the same version. Otherwise it falls back to the package's own types, README or changelog, and marks the claim `(verify)` when none of them settles it.
