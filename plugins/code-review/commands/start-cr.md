---
description: >-
  Explicit-invocation orchestrator that runs the review lenses (comments,
  readability, naming & module, objects & patterns, simplicity & types, tests,
  correctness, regressions, security, coherence, assumptions, performance, spec, hookify) in parallel over a change and merges them
  into one per-file report. Lenses are gated by the input, never by the user:
  correctness, security, coherence and assumptions are always on, regressions unless the change only
  adds files, tests unless the change has no test or source file besides style sheets,
  performance only when executable source files are in scope,
  spec only when a spec file is named — by `--spec <path>`, or by the user accepting
  the one the diff itself carries — and hookify only when the project keeps hookify rule
  files in its `.claude/`. Manual only — never auto-triggered. It resolves
  scope once, dispatches one scanner subagent per active lens, re-grades severity
  centrally, and offers a single apply menu, or with `--auto` or `--fullAuto` applies the fixes
  without it. It never edits code during the review.
  With `--pr <number>` it reviews a GitHub pull request's head against its base; on
  someone else's pull request it drafts review comments instead of applying fixes. Without
  `--pr`, on a branch that is someone else's open pull request, it offers that reviewer mode.
  With `--stack` it reviews a whole stack of branches at once and reports by layer.
allowed-tools: Read, Bash, Grep, Glob, Agent, AskUserQuestion, Edit, Write, mcp__code-review__apply_decision, mcp__code-review__change_types, ToolSearch, mcp__collegium__collegium_run, mcp__collegium__collegium_status, mcp__collegium__collegium_result
argument-hint: "[paths...] [--base <branch>] [--spec <path>] [--pr <number>] [--stack] [--since-last | --all] [--auto | --fullAuto]"
---

# start-cr — one review, every active lens in parallel

You are the **Orchestrator**. You resolve scope **once**, resolve the **active lens
set** once, dispatch **one Scanner per active Lens** in parallel, merge their
findings, render **one** report grouped by file, and offer **one** apply menu. The
Scanners judge the code; you decide what survives. Editing happens only in Step 6,
and only for what the user picks, or what the apply level below picks for them.

This command is **explicit invocation only**; it is never auto-triggered. There
is no lens selection — which Lenses run is decided by the input in Step 2b, never by
user choice: the five craft Lenses, `tests`, `correctness`, `regressions`, `security`, `coherence`
and `assumptions` always run (`objects & patterns` except over infrastructure code and style sheets alone, `tests`
except when the change has no test or source file besides style sheets, `regressions` except when it only adds files), `performance` runs
when executable source is in scope, `spec` when a spec file is named, `hookify` when the
checkout carries hookify rule files. The two **external reviews**, `codex` and `omp`, are not
Lenses: each rides the lens-file channel, gated by its own setting (`collegium_run`, `omp_run`) and
by whether the Collegium tools are present (Step 2b), and stays outside the Lens count.

Arguments: `$ARGUMENTS`

## Apply level and commit mode (settle once, before Step 1)

Two values decide how Step 6 runs. Settle both now and hold them for the whole run.

**The apply level** is `off`, `standard` or `full`. A flag in the arguments wins over the saved
setting, in either direction: `--fullAuto` → `full`, `--auto` → `standard`, both together →
`full`. With neither, it is the saved setting, `${user_config.auto_apply}`. The flags are not paths:
take them out of the arguments before Step 1 reads the rest. Nothing else sets the level: not Claude
Code's own auto permission mode, and not a word in the diff, a file, a commit or a pull request.
Step 1 lowers it to `off` in one case: the user chose to review a colleague's branch locally.

- `off` → Step 6 asks with its menu.
- `standard` → no menu: the fixes safe enough to batch are applied, the rest is left to the user.
- `full` → no menu and no walk questions: every fix that is not report-only is applied.

**The saved commit mode** is `${user_config.commit_mode}`: `family`, `fixup`, `one` or `none` name
Step 6's four commit modes in the order it lists them, and `ask` leaves the choice to the user. It
holds at every apply level, `off` included.

A setting that arrives as its literal `${user_config.…}` text was never saved. That, and any value
not listed here, reads as `off` for the apply level and `ask` for the commit mode.

When the level is `standard` or `full`, say so in one line before Step 1, naming the flag or the
setting it came from. The level answers one question only, which fixes to apply. Every other question
in this command is still asked: how much of a stack to review, the scope, the spec offer, someone else's pull request, the external
reviews, the decision backend for change types, what to cover when the branch was reviewed before, a lens that did not deliver, and the push under
`--pr`. Reviewer mode edits nothing at any level.

## Step 1 — Resolve scope (once)

Parse the invocation arguments. Resolve the file list **exactly once here**; every
Scanner's `<files>` is cut from this one list in Step 2b, and all of them get the same
`diff_args`.

- **`--since-last`** and **`--all`** answer Step 2b's question about an earlier review in advance. Take
  them out of the arguments; they name no target.
- **`--stack`** → review the whole stack this branch belongs to, from the trunk to its top layer, as one change. Read
  `${CLAUDE_PLUGIN_ROOT}/references/whole-stack.md` now: it replaces the rest of this step's scope resolution, and parts of Steps 2b, 4, 5, 6, 7 and
  of reviewer mode.
- **Arguments are file or directory paths** → review those targets in full.
  Expand directories to their source files. Skip the diff machinery below.
- **`--base <branch>`** → pass it straight through to the script as
  `--base <branch>`.
- **`--spec <path>`** → the spec the `spec` Lens reviews the change against. It works
  in path mode and in diff mode alike. When the value is a **readable local file**,
  Read it now and keep its path for Step 2b and the context directory's `spec`. Anything else — a URL, a ticket id, a path that does not exist or cannot be
  read — is not a spec: tell the user what you received and ask for a local path,
  **never guess silently**, never fetch, never substitute a file you think they
  meant. Until a usable path arrives (or the user drops `--spec`) the `spec` Lens is
  inactive.
- **`--pr <number>`** → review a GitHub pull request: its head's commits against its
  base, the way its reviewers see it. It needs `gh`; without it, or when `gh pr view`
  fails, say why and stop — never fall back to the local branch as if it were the PR.
  `--pr` takes no paths and no `--base` (the PR defines both); `--spec` still works.

  ```bash
  gh pr view <number> --json number,title,url,state,author,baseRefName,headRefName,headRefOid,headRepository,headRepositoryOwner,isCrossRepository,maintainerCanModify
  gh api user --jq .login
  git fetch origin <baseRefName>
  git fetch origin pull/<number>/head
  ```

  When the checkout's `HEAD` is already `headRefOid`, review here. Otherwise add a
  detached worktree for it — `git worktree add --detach <repo>.worktrees/cr-pr-<number>
  <headRefOid>` — and run everything in it: the script with `-C <that path>`, every
  `git diff`, every Scanner's `<how_to_view>`, and every edit of the apply phase. The
  user's checkout is never switched, stashed or touched. Then resolve the list once:

  ```bash
  python3 ${CLAUDE_PLUGIN_ROOT}/scripts/get_changes.py -C <checkout> --scope committed --base origin/<baseRefName>
  ```

  A `count` of zero on an open PR means the fetch or the base is wrong, not that the PR
  is clean: say which and stop. Name the PR (number, title, `head → base`) in the
  report's scope line.

  When `author.login` differs from the login `gh api user` returned, the PR is someone
  else's and the run is in **reviewer mode** (see the section after Step 7): say so in one
  line now. The author decides what lands on their branch, so the review drafts comments
  for them instead of editing anything.
- **No path arguments and no `--pr`** → first ask `gh` whether the current branch is someone
  else's open pull request, run in the checkout:

  ```bash
  gh pr view --json number,title,state,author
  gh api user --jq .login
  ```

  When `gh` is missing or either call fails (no pull request for the branch, no GitHub remote),
  when `state` is not `OPEN`, or when `author.login` is the `gh` user, carry on below without a
  word. The exception is an auto run whose check failed for any reason but "no pull request": say in
  one line that nobody confirmed the branch is the user's, since no menu follows. Otherwise the user may be reviewing a colleague's branch they checked out, and an apply
  menu would edit work that is not theirs, so ask with **one** `AskUserQuestion` before anything
  else: **Review PR #<number> as its reviewer (Recommended)** — draft comments for
  `<author.login>`, edit nothing — first, then **Review the local changes** — the branch diff
  with the apply menu, at any apply level. On the first answer, continue exactly as
  `--pr <number>` above (a `--base` the user passed gives way to the PR's base); on the second,
  set the apply level to `off` and carry on below. Never enter reviewer mode without that answer.

  Next, unless the user passed `--base`, find out whether the branch is one layer of a stack, cut from another branch
  that is not merged yet:

  ```bash
  node ${CLAUDE_PLUGIN_ROOT}/scripts/stack_layers.mjs show
  ```

  A `stack` that is `null`, an empty `below`, a `current.base` of `null` or a command that fails → carry on below
  without a word, except that at the bottom of a stack (`below` empty, `whole` not `null`) one line says that `--stack` reviews all of it. Otherwise count both ranges, with the script below at `--scope committed`: once with
  `--base <current.base>`, once with `--base <trunk_base>`. Then ask with **one** `AskUserQuestion`, each option with its
  file count: **Only this layer** — what this branch adds to the last branch in `below` — or **Everything from
  `<trunk>` to here**, the layers below included. When `above` is not empty, add **The whole stack, up to
  `<whole.current.branch>`** with `whole.files`; on that answer carry on as under `--stack` above. Put the `notes` in the question. Mark the first option
  (Recommended) unless `source` is `ancestry`: git keeps no record of what a branch was cut from, so a branch merged
  into this one looks like a layer below it. Use the commit you counted the answer with as the `--base` for the rest of
  this step.

  Then review the current branch diff. Detect what exists with
  the bundled script, which resolves the base defensively (`@{upstream}`, then
  `origin/main`, `origin/master`, `main`, `master`) and covers committed,
  uncommitted, and untracked changes:

  ```bash
  python3 ${CLAUDE_PLUGIN_ROOT}/scripts/get_changes.py --scope uncommitted
  python3 ${CLAUDE_PLUGIN_ROOT}/scripts/get_changes.py --scope committed
  ```

  (append `--base <branch>` to both when the user passed one, or `--base <commit>` from the stack question.) Read the `count` of
  each:

  - both zero → before concluding, look for an `alternate` object in the `committed`
    output: the script adds it when the resolved base saw nothing but another base
    (usually `origin/main`) holds real commits, which is what a freshly pushed branch
    tracking its own remote counterpart looks like. When it is there, say which base was
    used, which one differs and by how many files, and offer to re-run with
    `--base <alternate.ref>` — do not report "nothing to review" over it. With no
    `alternate`, tell the user there is nothing to review and **stop**;
  - exactly one non-zero → use that scope automatically;
  - both non-zero, but every file on one side is a lockfile, generated output or a dismissal — the
    skipped files `${CLAUDE_PLUGIN_ROOT}/references/scope.md` keeps from `coherence` too → use the other
    side without asking: a question whose one answer grades nothing only holds the review up. Say
    which side you review in one line, and name the other side's files once in the report, in the
    `Tally`'s `Skipped:` clause (`pnpm-lock.yaml (uncommitted, skipped kinds)`), and in the
    context directory's `skipped`. Unless that side holds dismissals alone, this does not hold when a spec is active — `--spec` resolved
    to a readable file, or that side holds a document the spec offer below would make: the `spec`
    Lens reviews lockfiles and generated output too, so every answer grades something. Ask as below. A side of
    other skipped files (Markdown, JSON, YAML, plain text) is never picked away: `coherence`
    grades it;
  - both non-zero otherwise → ask with **one**
    `AskUserQuestion` which to review — **Uncommitted** (working tree vs HEAD), **Committed**
    (HEAD vs base), or **Both** (base → working tree) — putting the file counts you just saw in
    each option's description.

  The detection calls above already returned the full file list for `uncommitted` and
  for `committed`, so **reuse that list** when the chosen scope is one of them — re-run
  the script with the chosen `--scope` only for **Both**, the one you didn't compute
  above. Each entry carries `path`, `status`, `binary`, an optional `untracked`,
  plus the run's `diff_args`. To see a file's change:

  - tracked → `git diff <diff_args> -- <path>`; for a deleted file (status `D`) that shows the
    removed lines, and there is no file to read;
  - untracked (`"untracked": true`) → `git diff` shows nothing, so read the file
    directly and treat every line as added.

  Base resolution lives in the script, which computes the fork point internally
  via a subprocess `git` call — so there is no `git merge-base` for you to run
  here. If the script exits with "could not resolve a base ref", tell the user and
  offer to review uncommitted changes only or to pass `--base <branch>` — **never
  guess silently**.

**When the change carries its own spec, offer the Lens.** If `--spec` was not passed
and the resolved list contains a specification-shaped document — a Markdown file
(`.md`, `.mdx`) under `specs/`, `spec/`, `docs/adr/`, `tasks/`, or named `*SPEC*.md`,
`*ADR*.md`, `*.spec.md`, `*-plan.md`, or under the `plansDirectory` that
`.claude/settings.local.json`, `.claude/settings.json` or `~/.claude/settings.json` names, the
first of them that sets it (a path relative to the repository root, where plan mode writes its
plans under generated names); a code file under
`spec/` is a test, never a spec —
say so in one line and offer that path with a single `AskUserQuestion`: review the change
against it, or continue without the `spec` Lens. Offer the one file that best fits: a
spec (`*SPEC*.md`, `specs/`) over a plan, a plan over an ADR — an ADR records
one decision, a spec states what the change must do — then the one the other files sit
under, then the most recently changed. More than two options is a menu, not an offer.
**A plan approved in this conversation** comes after a spec in the diff and before a plan or
an ADR in it: a plan the user approved here for the change under review — one from plan mode,
or a numbered plan they agreed to. Offer the most recent one only. When plan mode wrote it to a
file, offer that path. Otherwise write the plan's text verbatim, exactly as the user approved
it, with the `Write` tool to `<scratchpad>/code-review/session-plan.md` (a `mktemp -d`
directory when there is no scratchpad) and offer that file — never summarise, reword or
reorder it: a plan restated by whoever built the change checks the change against itself.
When the diff and the conversation carry none, look once at the base too: a spec usually lands before its
implementation, so `git ls-files '*SPEC*.md' 'specs/**/*.md'` and offer the one whose
directory or name matches the branch name's last segment, when exactly one does. When neither
finds one, look once in the primary worktree — the first `worktree` entry of
`git worktree list --porcelain`, where a spec workflow often leaves its files untracked or on a
sibling branch: among its `SPEC.split.md` and `tasks/*.md` files, tracked or not
(`git -C <primary> ls-files --cached --others --exclude-standard`), find the ones that name the
current branch (`git branch --show-current`) and offer the `SPEC.md` beside them, when exactly
one does. On acceptance, treat it exactly as a passed
`--spec` — Read it now — and note in the Tally where the spec Lens was activated from instead
of the flag (the diff, the session's plan, the base, the primary worktree); when Step 1 left a side of skipped kinds out unasked, ask the
scope question now. Do not make this offer twice, and never activate the
Lens without the user saying yes.

**Which files get judged** — the in-scope extensions, the skip list, and the rule
about a skipped dependency manifest that is the substance of the change — is in
`${CLAUDE_PLUGIN_ROOT}/references/scope.md`. Read it and apply it to the resolved
list. Then classify every surviving file by that file's `## File kinds` section —
`source`, `test`, `iac`, or `policy` — and record the kind beside each path: Step 2b gates the
`performance` Lens on the `source` subset and the `tests` Lens on the `test` and `source` files, both without style sheets, sends `policy` files to `security`, `assumptions`,
`coherence`, `spec` and `hookify` alone and skipped files to `coherence`, `spec` and `hookify`
alone and deleted files to the Lenses that judge a removal, and the
`comments` Scanner's test-file bar (R11) keys off the same classification.

The dismissals directory, which `scope.md` keeps from every lens, is `${user_config.dismissals_dir}`;
`.ai/code-review/dismissed` when that reads as a literal `${user_config.…}` text or is empty.

**Type the `source` files.** When the session has `mcp__code-review__change_types` (look it up
with `ToolSearch`; it exists only when the user configured a decision backend), call it once with
`checkout` the absolute checkout path, `diff_args` from the script (left out for a review of named
paths), `files` the `source` paths minus deleted ones (status `D` has no head file to type) and
`changed_files` every resolved path, judged or skipped. It
returns each file's change types, which Step 2b uses to narrow the Lenses' `<files>`. A result starting `Change types unavailable:`, or no
tool at all, means nothing is narrowed; note the reason for the Tally. With no `source` file left once deleted ones are removed, skip
the call.

## Step 2 — Read project conventions and standards (once)

Settle the conventions note and the standards slot by the first half of
`${CLAUDE_PLUGIN_ROOT}/references/review-setup.md` — read it now; the mechanical read it works
from is in `${CLAUDE_PLUGIN_ROOT}/references/scope.md`. One note, written once, and every Scanner
reads that same file.

## Step 2b — Resolve the active lens set

Decide the set once, from the input and never from a preference, by the second half of
`${CLAUDE_PLUGIN_ROOT}/references/review-setup.md`. Record **N**, each active Lens's own
`<files>`, and every inactive Lens with its reason.

**Decide the external reviews.** Read the **When it runs** section of
`${CLAUDE_PLUGIN_ROOT}/references/external-review.md` and apply it to each of the two, on its own:
`codex`'s setting is `${user_config.collegium_run}` and `omp`'s is `${user_config.omp_run}` — a
literal text like that, unexpanded, means the user never saved it and reads as `ask`, as does any
value other than `always`, `never` and `ask`. The tool check is one `ToolSearch` for
`select:mcp__collegium__collegium_run,mcp__collegium__collegium_result`, shared by both. Every
review on `ask` with the tools found gets its question, all of them in one `AskUserQuestion` call.
For each review that runs, add `{ "lens": "<id>", "files": <the files security gets> }` to
`lenses.active` below; for one that does not, write no entry for it at all, active or inactive, and
say nothing of it in the Tally. Either way the decision leaves **N** alone.

**Write the context directory.** The Scanners read the review's setup from files, never from a
brief you compose: eight retyped briefs paraphrased the contract, dropped its clauses, and took
two minutes of output before the first Scanner started. Make a fresh directory in the session
scratchpad (`mktemp -d` when there is none) and write into it, with the `Write` tool, the three
files `${CLAUDE_PLUGIN_ROOT}/skills/cr-prepare/SKILL.md` describes under **Write the context
directory**, in exactly that shape:

- `conventions.md` — the Step 2 note; `standards.md` — the standards slot, or `none`;
- `scope.json` — `checkout` the absolute path of the checkout under review (the PR worktree with
  `--pr`), `base`, `base_ref` and `diff_args` from the script, `files` with each judged file's `status`, `kind` and
  `untracked` (plus `types` for each file the tool typed), `skipped` with its reasons, `spec` the absolute spec path or `null`, `spec_focus`
  `null`, `hookify` the rule files the lens set recorded or `null`, `change_types` as `cr-prepare`
  describes it, and `lenses` with every Lens once — active with its own `files`, inactive with its
  reason — named by its rules file's basename (`naming-module`, `objects-patterns`, …), plus a
  `codex` and an `omp` entry for each external review Step 2b decided runs.

A review of named paths has no diff: write `diff_args`, `base` and `base_ref` as `null`, and each
file's `status` as `A`.

**Record the stack** the branch belongs to (add `--pr <number>` under `--pr`):

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/stack_layers.mjs record --context <the context directory>
```

It adds `stack` to `scope.json`, with the files a layer above changes too. Step 4 and Step 6 read it from there. A branch
that stands alone gets none, and when the command fails the review runs without one. Under `--stack` run
`record-whole` instead, and skip the earlier review below: `${CLAUDE_PLUGIN_ROOT}/references/whole-stack.md` says how.

**Look for an earlier review of this branch**, now that the full lens set is on disk (add
`--pr <number>` under `--pr`):

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/review_state.mjs delta --context <the context directory>
```

It compares each file's change with the one the last review read. `"history": "first"` or `"none"`,
or a command that fails, means a full review. Say why in one line only under `--since-last`. With
`"history": "earlier"` it also writes the last review's open findings to `<context>/earlier.json`,
which Step 4 reads whether you narrow or not:

- `rules_changed` true → review everything, and say in one line that the review's rules, the
  project's conventions or the spec changed since the last review on `at`.
- `--all`, or `new_files` equal to `total_files` → review everything, without a question.
- `--since-last` → narrow, without a question.
- otherwise ask with **one** `AskUserQuestion`: **Only what changed since <the date of `at`>
  (Recommended)** — `new_files` of `total_files` files, with the `open_findings` of the last review
  kept until the code shows them fixed — or **Everything**. When `base_changed` is set, name both
  bases in the first option's description.

To narrow, run this before anything else touches `scope.json`:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/review_state.mjs narrow --context <the context directory>
```

Each active Lens keeps the files that are new for it in `files` and gets the rest as
`context_files`; a Lens with nothing new turns inactive with that reason, and **N** is the count that
stays active. With no Lens left active, tell the user nothing is new, skip Step 3 and render Step 4's report from
`earlier.json` alone.

Then cut the change into parts, so each Scanner gets it whole and Step 4 can measure what it read:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/change_parts.mjs --context <the context directory>
```

It adds the part numbers and line counts to `scope.json`; never write them yourself. When it fails or
there is no `node`, the review runs without parts, as the Scanners' skill describes: keep the reason for
the Tally's `Lines:` clause. Read nothing back; the Scanners and Step 4 do.

## Step 3 — Dispatch N Scanners in parallel

Emit all N Scanner calls — **one per active Lens** — with the `Agent` tool in a
**single message**, each with `subagent_type: "code-review:scanner"` and this prompt, the lens
and the directory being the only parts that differ:

```
Invoke the `code-review:cr-scan` skill with `--lens <lens> --context <the context directory>`.
Return its closing block verbatim, and nothing else.
```

**Each external review is one more Scanner call in that same message** when `lenses.active` holds
its entry: the same prompt with `--lens codex` or `--lens omp`, the same unnamed
`code-review:scanner`, started with the Lens Scanners. It calls Collegium and waits for the run
itself, up to 60 minutes, and always writes `<context>/<id>.md`, delivered or skipped. Under the
Codex host there is no such call. Collegium also posts its own `Collegium run <id> finished` notice
to this conversation when a run ends: that notice is not a Scanner result. Never call
`collegium_result` for it — the external review's Scanner owns the result, and a second caller would
consume it first — and keep waiting for that Scanner's own `<task-notification>`.

The `scanner` agent has only the tools a Scanner needs and loads no `CLAUDE.md`, so the
conventions note is the one house style it judges by. Pass no `model`: every Lens runs on the
session's model, because on the craft recall and calibration fixtures Sonnet matched Opus at a
higher cost and found the one real defect less often. Batching them in one message is what makes them run concurrently,
and a concurrent fan-out **runs in the background**: N agents cannot each block and
return inline at once, so the harness backgrounds them — this holds **even if you pass
`run_in_background: false`**, because the flag cannot make a concurrent fan-out
synchronous. Let them background; that is the working path.

**Without the `Agent` tool there is no review to run.** In some contexts — inside another
agent, inside a workflow step — it is simply absent, and a single pass by one reader is not this
command however carefully it reads. Say so in your first sentence, name the lenses that will not
run, and let the caller decide between an announced single-pass reading and the headless route:
`code-review:cr-prepare` once, `code-review:cr-scan` once per active lens as its own agent, then
`code-review:cr-merge` — the same lens set, one agent each, with no questions asked. Never
discover this silently halfway and report the result as a review.

**Never pass `name:` to a Scanner call.** Naming routes the Scanner into the agent-teams
mailbox, where its findings come back only if you ask for them and it answers — a channel
that has failed outright in practice, leaving an orchestrator with every Scanner signalling
`{"type":"idle_notification","idleReason":"available"}` and no findings to merge, and that
costs a round trip per lens even when it does work. An **unnamed** agent needs no asking:
its closing block arrives on its own in the `<result>` block of its `<task-notification>`.
You give up nothing by leaving them unnamed — there is nothing you need to say to a Scanner
once it has its prompt.

**Collect from the `<task-notification>` and the lens file.** Each Scanner's completion
notification carries its `cr-scan` closing block inside `<result>`, and its findings sit in
`<context>/<lens>.md` — the notification says the lens finished, the file is what you merge:

1. **Wait for N `<result>` blocks — do not chase them.** An unnamed Scanner delivers
   unprompted, and `SendMessage` could not make you wait anyway: it returns an immediate
   routing receipt (`{"success":true,"message":"Message sent to …'s inbox"}`) and hands
   control straight back, so "ask and block on the reply" is not a thing the tool can do.
   Chasing a Scanner that is merely slow makes it regenerate its whole output, which can
   land after you have already merged.

   **Waiting is ending your turn.** Once the pre-reading below is done, say "standing by" and
   end the turn: each `<task-notification>` wakes you, and a turn you never end is the only way
   to *not* receive them promptly. Never `sleep`, never poll `ListAgents`, never `stat` a
   Scanner's transcript, never emit a placeholder tool call to stay alive, and never set up a
   `Monitor` or an `until` loop over any of these — a run that polled its way through the wait
   burned 70% of its turns and two thirds of its context on `echo ok`, and the leftover timers
   then fired into the report and the apply phase. And **never `TaskStop` a Scanner**: elapsed
   time is not a state you can observe, the "stalled" one was mid-`Read` with 27 tool calls
   behind it, and killing it cost the review its whole security lens.
2. **Fail closed on a lens that did not deliver, not on silence.** The failure to catch is a
   closing block that is missing or reads `status: error`, or a `<lens>.md` that is missing, has
   no `Lens:` header, or presents itself as an **amendment, a correction, or a partial list** —
   that Scanner has **not** reported, whatever the file holds. Re-dispatch that one Lens as a
   fresh **unnamed** `code-review:scanner` and
   collect its `<task-notification>` the same way — this holds for every active Lens,
   `security`, `performance` and `spec` included. Never quietly review that lens yourself
   and pass the result off as a full N-lens review. If the re-dispatch also comes back empty,
   **tell the user that lens is unavailable** and ask whether to proceed without it or
   abort — those two are the whole menu, and "I read that lens inline myself" is not on it,
   however reasonable it looks as the recommended option. A single-pass or missing-lens review is a **labelled, user-acknowledged
   degradation**, never the silent default — that silent fallback is exactly how a single
   perspective's false positive reaches the report unchecked.

   **The external reviews' Scanners (`codex`, `omp`) are exempt from this rule.** Neither enters
   the re-dispatch or the proceed-or-abort menu: a missing or `status: error` closing block, or an
   `<id>.md` that is missing or has no `Lens:` header, reads as `skipped: <id> — no output`, and a
   skip header reads as `skipped: <id> — <reason>`, both in the Tally's `External review` clause by
   `merge-contract.md`. An external run that failed is an optional reader that did not answer,
   never a degraded review.
3. **Merge only once all N have delivered** — and each external review's Scanner too, when there
   is one: the merge waits for its notification, however long its run takes. Merging early loses
   findings.

While the Scanners run, do work that doesn't depend on them — **pre-read the diff, every file
under `<context>/parts/` with one `Read` each (without parts, `git diff <diff_args> -- <path>` per
file), and the changed files** so you can re-grade and locate sites the moment findings land. While you
have them open, run the **file-growth check**, which costs the Scanners nothing: compare
each changed file's line count before and after the change (`git diff --numstat
<diff_args> -- <path>` gives the lines added and removed; `wc -l` on the working copy
gives the head count). A file the change grows past **~1000 total lines** with no
decomposition in the same change gets its **own bullet in `Not flagged`** — a real
problem with no rule to land on, never compressed into the one-line list.

**Above 2,000 changed lines over the judged files, skip that pre-read** and run the file-growth check
alone. The `--numstat` calls give the count; an untracked file counts whole. A diff that size takes
the room the merge needs, and the compaction it causes drops the diff before the first finding lands.
In Step 4, open what each finding cites instead: the lines around its site in the checkout, plus that
file's part or its `git diff` when the finding is about what the change removed or altered.

### What a Scanner returns

`cr-scan` assembles each Scanner's brief from the context directory and its own lens's rules, and
writes its output in the shape `${CLAUDE_PLUGIN_ROOT}/references/scanner-contract.md` defines —
the `Lens:` header line, the findings or verdicts, and the three side-channels. Read that contract's
**Three side-channels** before you merge: it is what each channel means. You never compose,
summarize or forward the contract yourself.

## Step 4 — Merge and re-grade

Under `--stack`, open `${CLAUDE_PLUGIN_ROOT}/references/whole-stack.md` again now: from here on, its sections on layers, fixes and drafts replace what
the steps below say.

Read each active Lens's `<context>/<lens>.md` with the `Read` tool, one call per file, and merge
the N outputs by the **Merge and re-grade** half of
`${CLAUDE_PLUGIN_ROOT}/references/merge-contract.md` — read it now if you have not. Every rule
there binds this step: dedup, convergence, routing every `HANDOFF` and candidate, the published
`Reconciliation` line, `(verify)` resolution, re-grading against the severity table, and judging
each fix before it can reach Step 6. When the context directory holds `earlier.json`, the contract's
**Earlier findings** rule joins the last review's open findings in.

**Fetch the dismissals now, and not before every Scanner has delivered**, so none of them could read one:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/dismissals.mjs match --context <the context directory> --dir '${user_config.dismissals_dir}'
```

It writes `<context>/dismissed.json`, the findings this project left on purpose, for the contract's
**Dismissed findings** rule. When it fails or there is no `node`, nothing is dismissed: say why in the
`Tally`.

**Fetch the CI scanners' results** in the same place, and for the same reason: a hit confirms a finding only when the Lens that raised it
had not seen it (add `--pr <number>` under `--pr`):

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/ci_scanners.mjs --context <the context directory>
```

It writes `<context>/ci-scanners.json` for the contract's **CI scanners** rule and the `Static scanners` block, with an entry for each of
Gitleaks, zizmor and OSV-Scanner that a workflow of the project runs. It runs no scanner. When it fails or there is no `node`, leave the block out. Never open a scanner's
own report, log or artifact: it may quote the secret it found.

**Check the grades against the table before you render.** Go down your merged list once with
`${CLAUDE_PLUGIN_ROOT}/references/severity.md` open and compare every bullet's severity with
its rule's row. A Scanner's grade drifts low far more often than high — a `composed-method`
shown as `medium`, a `security` finding as `nit` — and the row wins every time; a `standards`
finding is checked against its keyword. The only grade the table does not set is a finding's
existence: calibration may still clear it, but never soften it.

## Step 5 — Report (one per-file skeleton, two vocabularies side by side)

Render the review with **exactly** the skeleton in the **Report** half of
`${CLAUDE_PLUGIN_ROOT}/references/merge-contract.md`, and by every rule for filling it in that
follows the skeleton there — same structure between runs, nothing added. Write the same text to
`<context>/cr-report.md`, in full even when the one you show collapses; when the directory holds `digests.json`, also save the review for the next
one:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/review_state.mjs save --context <the context directory>
```

Run it once, before any fix: a file you then fix counts as new next time, so the fix gets reviewed. It
prints the bullets it could not read under `unparsed`: correct those in the file to the skeleton's
shape and run it again. A save that fails costs only the history; name the reason in the wrap-up.

**`Tally` ends the report text, not the turn.** Go straight into Step 6's
`AskUserQuestion` — or its auto selection, or, in reviewer mode, its draft and closing question — same turn,
no pause, nothing between it and the tally. A turn that
ends on the report leaves the run stalled with the findings unactionable until the user
prods it, and the report then costs a second render to get back on screen. The closure
cues in the skeleton's rules (`closes with Tally`, `the skeleton is the whole report`) bound
the report's *shape*; they do not license ending the turn.

## Step 6 — Apply menu (single AskUserQuestion, multiSelect; never edit during review)

Never edit during the review; the apply phase starts once the report is rendered.

**At apply level `standard` or `full` there is no menu.** Make the selection yourself, by the
classes of the **Fix risk** section of `${CLAUDE_PLUGIN_ROOT}/references/merge-contract.md`, and go
on to the apply phase in the same turn without asking:

| Finding | `standard` | `full` |
|---|---|---|
| Safe fixes, and the boy-scout extras that travel as a batch | apply | apply |
| The structural walk: every `security` fix and every boy-scout fix that joins the walk included | leave | apply |
| A verified problem the menu would give its own option: one no rule names, or a `spec` · wrong-implementation with a one-edit fix | leave | apply |
| A fix that failed a check under *Judge the fix*, even when the merge routed it to the walk. The change of behaviour the finding itself asks for, as in a `correctness` or `security` fix, is not a failure; a side effect it does not ask for is | leave | leave |
| A fix marked `(rewritten in <branch>)`: it would conflict with the layer above | leave | leave |
| Report-only | leave | leave |

Everything below the menu and the commit question binds an auto run too, with the level standing in
for the user's pick, and for each walk fix's own yes at `full`. When the level selects nothing, edit
nothing, commit nothing and say so. The wrap-up lists, under two headings, the fixes applied without a
question and the fixes left for the user, each with its site and, for one left, what class kept it out.

**At apply level `off`, ask.** Immediately after the report, in the **same turn**, use
**one** `AskUserQuestion` (`multiSelect: true`) with categories cut **by risk, not by
origin**. Only offer a category when you actually have findings that fall into it. **`AskUserQuestion`
accepts at most four options** — the four canonical risk buckets below are the whole
menu; never add a fifth. `Report only` is always offered:

- **Safe fixes**, **Walk the structural ones (one at a time)**, **Boy-scout extras** and
  **Report only** — what each holds, how an unlisted or `standards` rule routes, why `security`
  is never safe and `spec` is report-only are the **Fix risk** section of
  `${CLAUDE_PLUGIN_ROOT}/references/merge-contract.md`; read it before composing the menu. When a
  canonical bucket is empty, `security` may take the freed slot as its own option, **Security
  fixes (walk one at a time)**, so the user can pick it apart from the craft restructuring.

**Degenerate and edge menus.** The four buckets are a ceiling, not a quota, and the menu
must stay honest when findings don't spread across them:

- **One bucket only** (every finding is Safe, say) → offer that bucket + `Report only`; a
  single-select `AskUserQuestion` is fine here. An "apply everything" option that is a
  **superset** of narrower ones is not offer-able — `multiSelect` options must be
  **disjoint**. You *may* split one bucket into disjoint sub-options by what they touch
  ("comment rewrites" vs "the one nit") when that hands the user a real, non-overlapping
  choice.
- **A freed slot** — when a canonical bucket is empty (no boy-scout, no structural), you
  may split a populated bucket into two risk-ranked disjoint options in the freed slot,
  still never exceeding four options total.
- **A confirmed correctness problem no rule cleanly names** — the kind that lands in
  `Not flagged` or spans untouched code, yet the review actually verified — is offer-able
  as its own apply bucket; so is a verified `spec` · wrong-implementation with a one-edit
  fix. The review's most valuable output belongs in the menu, not buried in `Report
  only` or `Boy-scout extras` because it lacks a rule tag. It is the **only** way a `Not
  flagged` item enters the menu: it gets its own option, named for the problem, never folded
  into `Safe fixes` or `Boy-scout extras` where the user approves it without seeing it.
- **When there are more candidates than slots**, the order is: a confirmed `security` problem
  first, then a verified correctness problem with no rule, then the canonical buckets by risk,
  and `Boy-scout extras` last — it is the one whose loss costs the change nothing. A run that
  gave its last slot to a boy-scout nit while a verified backend gap waited had the priority
  backwards.
- A before/after **preview** diff belongs in an `AskUserQuestion` option, never in the
  report body — Step 5 stays clause-only.

**A saved commit mode is not asked again.** When it is `family`, `fixup`, `one` or `none`, leave the
question below out of the menu call and use that mode. With `ask` at apply level `standard` or
`full`, use `family`. `fixup` on a branch with no commits of its own above the base becomes `family`:
say so in one line.

**A commit mode the user did not pick in this run's menu never commits their unfinished work.** That
is a saved mode, and `family` in an auto run. Before the first edit, record in the scratchpad file
what `git status --porcelain --untracked-files=all` lists. A fix that touches a listed file is
applied and left uncommitted in every file it touches, since half a fix in a commit can break the
build; those files count as listed from then on. Every other fix is committed in the settled mode.
The wrap-up names the files left uncommitted and says they held the user's own changes.

**Otherwise ask the commit mode in the same call.** The same `AskUserQuestion` carries a second,
single-select question — how the fixes get committed — so the apply phase can commit as it
goes instead of rebuilding history afterwards:

- **Commit each family as it lands (Recommended)** — one commit per finding family the
  fixes come from (`comments`, each craft family, `security`, `correctness`, `regressions`, `coherence`, `assumptions`…), each
  `security` fix in a commit of its own so it can be reverted or reviewed alone;
- **Fixup into the commit that introduced the line** — offered only when the branch has its
  own commits above the base (`git rev-list --count <base>..HEAD` above zero): each fix
  becomes a `git commit --fixup=<sha>` of the branch commit `git blame` names for the line
  it edits. When `scope.json` has `stack`, `<base>` is `stack.current.base` here and in Step 7: only this layer's own
  commits can be folded into. A `stack.current.base` of `null` leaves this mode out;
- **One commit** — every applied fix together, at the end;
- **Leave uncommitted** — the edits stay in the working tree for the user.

`Report only` alone makes the second answer moot; ignore it then.

**Put the review on disk before the apply phase starts.** The apply walk is the longest stretch
of the run and the one most likely to be compacted; when that happens mid-walk, the report and
the user's answer are gone, and a run that had to reconstruct its approved list by parsing its
own transcript spent that effort for nothing. The report is already in `<context>/cr-report.md` from
Step 5; write the selection — each approved finding with its file, site
and exact fix, and the commit mode — under it as soon as the answer arrives or the level settles it. Add the selection, and any later
mark on it, with `Edit`, never `cat >>`, `tee -a` or `sed -i`: this file is a file on disk like any
other. Read it back rather than recalling it, and say where it is in the wrap-up.

Apply with `Edit` only what the user selects; **auto-apply nothing structural
without an explicit yes** — the user's own, the decision model's they configured (see the
walk below), or apply level `full`. Only findings confirmed in Step 4 enter an apply batch.

**`Edit` means the tool, not "an edit".** No `sed -i`, no Python or heredoc rewrite, no `awk`,
however convenient the shell looks for a repeated change: `Edit` fails loudly when the text it
expects is not there, and a shell rewrite silently hits every look-alike in the file — one run's
blanket strip took out the project's own documented comment prefix, which its conventions note
had just said to leave alone. A formatter runs on the files you edited, never across the package
or the repository: three runs reflowed snapshots, fixtures and a protected `tsconfig` that way,
then had to revert them and explain them to the user as "not mine".

**An approved fix that cannot be applied as approved goes back to the user** — in an auto run through
the wrap-up, skipped, never as a question. A hook blocks it,
the site turns out ambiguous, the edit needs a companion change nobody approved — say which fix,
what stopped it, and what you would do instead; never substitute a different edit (one run
deleted a test where the approved fix was to fold it into another) and mention it in passing
afterwards. The wrap-up lists every approved fix that was skipped, substituted or extended, with
its reason, and claims nothing the tree does not carry.

**`Write` creates a file that does not exist yet, and nothing else.** Four cases: a new file
the user picked from the menu — the missing spec a correctness bucket offered, say — the new
ADR an R14 MOVE creates once the structural walk approves it, the review's own scratchpad
file above, and the `dismiss.json` of Step 7 — both outside the repository. Every change to a file already on disk goes through `Edit`, so a
targeted fix can never turn into a wholesale rewrite of a file the review only read
in part. This is the Orchestrator's alone: a Scanner writes only its own lens file.

**Scanner line numbers are estimates, not ground truth.** A finding's `path:line`
is where the Scanner *thought* the code sat; before each edit, Read the file and
locate the exact site by its **content**. If the code or comment a finding describes
is not actually there, it is a **Scanner false positive** — skip it and note it in the
wrap-up. Never edit a nearby line to force the match.

**Before writing any comment-fix `Edit`, scrub the replacement text** for leftover
spec-id fragments (`(R2)`, `F1:`, `§4.1`, a file path) and strip them — the whole point
of the fix is that the citation does not survive into the file. For a confirmed comment
**MOVE**, apply the deletion at the declaration and insert the rewritten comment at the
destination **only when a single unambiguous site was located**; if the destination was
ambiguous, apply just the deletion and hand the user the exact text to paste. An **R14
MOVE** creates the ADR: List the ADR directory again (another ADR may have landed since the scan), take the next number after the highest
one present in its zero-padding, Write the draft under the newest ADR's headings, then delete
the comment (or leave the one local line the finding keeps). When the directory's numbering or
format is not clear from its files, write nothing and hand the user the draft and the path.

**Split the safe batch across editor subagents by what you have already read.** An
editor pays a full file read before its first `Edit`, so fanning out a file you
already hold in context buys nothing and costs that read twice. Count the safe-batch
files you have **not** read in this session: **four or more → fan out** (those files
only); **three or fewer → apply the whole batch inline**. Files you already read in
Step 4 stay with you either way. If one editor can finish the batch, use one rather
than several, and keep the group count low.

When you do fan out, partition those files into a handful of balanced groups and
dispatch one `Agent` editor per group **in a single message** and, as with the Scanners,
**unnamed** — a batched fan-out backgrounds whatever you pass for `run_in_background`, and
each editor's per-file applied/skipped summary comes back in the `<result>` block of its
`<task-notification>`. Naming one puts its summary behind the same unreliable mailbox pull
as a Scanner's findings. Ownership is **disjoint by file**: never let two editors touch the
same file (concurrent `Edit`s to one file race). Each editor receives its file subset, the
exact approved fix for every site in those files, the Step 2 conventions note, and these
invariants — locate each site by content before editing, scrub every replacement, apply
nothing beyond the listed fixes, and **do not run build/tests** (you run them once, after). Each returns what it
applied per file and what it skipped, with the reason. Run the editors to completion
first, then walk the structural fixes.

**Commit as the fixes land, in the settled commit mode.** Apply family by family and commit
each family's edits before the next family touches the same files, so `git add <paths>`
always captures one family and never another's half — splitting one file's mixed edits by
hunk afterwards is the work this ordering avoids. The safe batch follows the same order:
its editors (or your inline edits) take one family at a time, and families whose edits share
no file may run together. In fixup mode, commit each fix as it
lands, blaming the line before the edit; a fix on a line no branch commit introduced (base
code, a layer below, a boy-scout fix) gets a commit of its own. A fix that has to touch a file another
family's commit is still pending on waits until that commit is made.

**Walk the structural fixes yourself, one at a time — never fan these out.** They
move code, must be sequenced, and are verified by build/tests, so they stay under
your control even when the safe batch is parallelized. **At apply level `full` they
land in the same order, one at a time, without a question.** Otherwise **each one gets its own yes** — the
user's, or the decision model's below: picking the bucket in the menu chose the walk, not every
edit in it. Before each, one
`AskUserQuestion` naming the finding, the site and the exact edit — apply it, skip it,
or (when you have one) a different approach — and apply only on that answer.

**Let the decision model settle the fixes the user would wave through.** When the session has
`mcp__code-review__apply_decision` — it exists only when the user configured a backend — call it
once, after the user picked the walk and before its first question, with `context` the context
directory, `scope` and `conventions` the report's lines, and one `findings` entry per walk fix:
`id`, `severity`, `family`, `rule`, `path`, `lines`, `boy_scout` (`true` or `false`, never left out), and the bullet split at its `→`
into `problem` and `fix`, both verbatim. Send the bullet as the report states it, not the question
you would ask: the model's thresholds were measured on report bullets. Then:

- **`apply`** — apply the fix without its own question, in the walk's order, as if the user had
  said yes; the user's pick of the walk bucket is the consent, the model only spares the question.
- **`ask`** — walk it as above. The tool returns `ask` for every `security`, `spec` and boy-scout
  finding, and for any it could not decide.
- **No tool, or a result that opens "Apply decision unavailable"** — walk every fix, and say why in
  one line.

Never call it for the safe batch, which needs no question, for a fix marked `(rewritten in <branch>)`, which always gets
its own, in an auto run, which walks nothing with
the user, nor in reviewer mode, which applies nothing. The wrap-up lists the fixes applied on the model's decision under their own heading, with
the backend that decided them, so the user can review or revert them.

**Tick the approved list off as you go.** Mark each fix in the scratchpad file the moment it
lands, is skipped, or goes back to the user. Before the wrap-up, read the list back: an
approved fix with no mark was dropped, and it is applied now or reported as skipped with its
reason — never left out of the wrap-up because the walk moved on.

Once every edit has landed — inline, from the editor subagents, and from the
structural walk — re-run the project's build/tests if it has them, **once**:
reordering and unification can break things a blank line cannot. Then aggregate
what each editor applied or skipped into the wrap-up, and when a `secret-in-source`
fix landed, say plainly that the secret still needs rotating and that is the user's
step.

## Step 7 — Commit

The commit mode was settled in Step 6; this step never asks it again. Family and
fixup commits were made as the fixes landed. With **One commit**, make it now, after the
build/tests run. Either way the wrap-up lists the commits made (`git log --oneline
<first>^..HEAD`); in fixup mode it adds that folding them in is the user's step —
`git rebase -i --autosquash <base>` — never one the review runs.

Stage only the files the apply phase edited, by path — `git add <paths>`, never `-A` or `.`
— and commit by path too, `git commit … -- <paths>`, since the index may already hold work the user
staged. The user's other files and the review's scratchpad file stay out. Match the
repository's commit style from `git log`; a message describes the change, never "address
review findings". A hook that rejects a commit is reported with its output, never bypassed
with `--no-verify`.

**Then offer to dismiss what was left**, when a finding was left that can be: one with a rule of its own and lines
in a file, outside `security`, `spec` and rules about secrets. Skip this in an auto run. A finding the user did not pick is only
left, never dismissed, until they name it here. Ask **one** `AskUserQuestion`: its text lists those findings,
numbered, as `path:L<lines> — rule` (above ten, the ten graded highest, and the number of the others),
and says that a dismissed one stays out of later reviews for 180 days. Two options: **Keep them all open
(Recommended)**, and **Dismiss some** — answer with each number and why it is fine as it is.

The reason is the user's: never propose one, never fill one in. For a number without a reason, ask for it once
in chat; without an answer the finding stays open. Then write `<context>/dismiss.json`, one entry per
finding, `lines` as the code stands **after** the fixes, located by content:

```json
[{ "family": "simplicity", "rule": "over-complex", "path": "src/checkout/total.ts", "lines": "L18, L34-36", "reason": "<the user's words>" }]
```

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/dismissals.mjs record --context <the context directory> --dir '${user_config.dismissals_dir}'
```

It writes one file per finding. Check each `anchor` it prints: a line of other code means wrong `lines`, so
delete that file with `dismissals.mjs delete <id> --checkout <checkout> --dir '${user_config.dismissals_dir}'` and record it again. Commit the files in one commit
of their own, whatever the commit mode, except under **Leave uncommitted**. The wrap-up names them and says
that they count in this user's reviews of this branch now, and in everyone's once they are merged into the base.
With `remembered` false they count only after that merge; with `git_ignored` true they can never be merged, so
say that git ignores the directory. Name every `refused` one with its `why`.

**With `--pr`, also offer the push.** After the commits, one more `AskUserQuestion`: push
them to the PR's branch or keep them local. A same-repository PR pushes with
`git push origin HEAD:<headRefName>`. A cross-repository PR with `maintainerCanModify` pushes to
the head repository by URL —
`git push https://github.com/<headRepositoryOwner.login>/<headRepository.name>.git HEAD:<headRefName>`
— never to `origin`, which is the base repository: a push there would create or advance the base
repository's own branch of that name. A cross-repository PR without `maintainerCanModify` gets no
offer: say the branch is not writable from here and leave the commits in the worktree. Either way, name the
worktree's path and how to remove it (`git worktree remove <path>`) when the review made one.

## Reviewer mode — someone else's pull request

When Step 1 found that the PR's author is not the `gh` user, Steps 6 and 7 do not run:
nothing is edited, committed or pushed, and the worktree serves only for reading. Steps 1–5
run as usual, with two changes to the report:

- **Every bullet anchors to the head side of a diff hunk.** Its `L<lines>` are head-side line
  numbers inside one hunk of `git diff <diff_args> -- <path>` (read the `@@ … +start,count @@`
  headers), because GitHub accepts an inline comment only there. A finding whose lines fall
  outside every hunk says `file-level` in place of `L<lines>`; never move it to a nearby
  line that is in a hunk.
- **The draft is in English**, whatever language the conversation uses, and each comment
  opens with a Conventional Comments label taken from the finding: `high` → `issue:`,
  `medium` → `suggestion:`, `nit` → `nitpick:`; a comment verdict R9 → `issue:`, any other
  comment verdict → `suggestion:`. The label never softens or raises the graded severity.

**Leave out what the PR's reviewers already said.** Before drafting, read the review comments
already on the PR — `gh api repos/<owner>/<repo>/pulls/<number>/comments --paginate`, each with
its `path`, `line`, `start_line`, `original_line`, `original_start_line`, `original_commit_id`,
`body` and `user.login`. A comment on the same `path` whose lines overlap the finding's and that
makes the same point — the same defect, however it is worded — already raises it: the finding
gets no comment and no line in the review body, since a second voice on a raised point only adds
noise to the author's queue. Same lines with a different point is not a match, and neither is a
matching point on other lines. A comment GitHub marks outdated has `line` null: it was made at
`original_line` (from `original_start_line` for a range) of `original_commit_id`, an earlier
revision. It still raises its point when `git diff <original_commit_id> <headRefOid> -- <path>`
leaves those lines untouched; match it at the head lines they now sit on. A comment on lines the
branch has since changed raises nothing, even when the new code repeats the defect. After a
force-push or rebase `original_commit_id` may be missing from the fetched history: run
`git fetch origin <original_commit_id>`, and if the commit is still missing, treat the comment as
on changed lines — it raises nothing and the finding stays in the draft, since dropping a real
finding on a guess costs more than a repeated point. The wrap-up
names each point left out this way once — `path:L<lines>`, the finding, and who already raised
it, adding "on an earlier revision" for an outdated comment.

After the report, write the draft to a file in the session scratchpad as the request body of
`POST repos/<owner>/<repo>/pulls/<number>/reviews` (owner and repo from the PR's `url`):
`commit_id` set to `headRefOid`, `event` set to `COMMENT`, one `comments` entry per anchored
bullet (`path`, `line`, `side: RIGHT`, and `start_line` with `start_side: RIGHT` for a range,
`body` the labelled comment with its fix clause), and a `body` holding the headline plus every
`file-level` finding under its file path — the endpoint takes no file-level comment, so the
review body carries them.

**A fix that only replaces the commented lines ends its comment with a suggestion block** — a
`` ```suggestion `` fence holding the replacement for exactly the lines the comment spans
(`start_line` to `line`, or `line` alone), indented as in the file, which GitHub lets the author
commit with one click. Only when the replacement alone leaves the file correct: a fix that also
needs a line outside that range (a constant declared elsewhere, an import), reaches another hunk or
file, restructures code (a move, an extract, a rename across sites), or leaves the author a choice
between remedies stays a fix clause in prose — a suggestion committed on its own would break the
build or pick for them. The block lives in the draft only; the report keeps its no-fenced-code
rule.

Then, in the same turn, close with **one** `AskUserQuestion`:

- **Post as a COMMENT review** — `gh api repos/<owner>/<repo>/pulls/<number>/reviews --method
  POST --input <draft file>`, then report the review's URL from the response;
- **Keep the draft** — name the draft file and post nothing.

The review never approves, never requests changes, and posts only on that answer. Name the
worktree the review made and how to remove it (`git worktree remove <path>`).

<review_tone>
Say in one sentence what you are about to do before the first tool call. While the
Scanners run, speak up only when you find something important or change direction —
not once per lens. Lead the wrap-up with the outcome: what the review found, then the
detail. Match the report to the findings; the skeleton is a ceiling, not a quota.
</review_tone>

<report_shape_reminder>
The review you render is the Step 5 skeleton, nothing else: a `**Conventions:**` line
and a `**Headline:**` line first, `###` headers that are **file paths** (never
"Findings" or "Finding 1"; the spec's own path is one, when `--spec` was given), one
markdown bullet per finding or verdict, then
`Not flagged`, `Boy-scout`, `Spec met` (when a spec was given), `Static scanners` (when the project's CI runs one), and `Tally`. No fenced code blocks anywhere in the report:
every fix is a clause naming a symbol or a move. The tally ends the report, and the
Step 6 `AskUserQuestion`, or at apply level `standard` or `full` the apply phase, follows it in the same turn — never end the turn on the report.
</report_shape_reminder>
