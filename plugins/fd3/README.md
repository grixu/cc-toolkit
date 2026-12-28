# fd3

fd3 is a Claude Code plugin that takes a feature idea to reviewed branches in your repositories.
You start three steps yourself:

1. Decide. Claude interviews you about the idea until every design decision is made, writes the
   decisions up as a spec, and checks every claim in the spec against your code.
2. Split. fd3 cuts the spec into small task files and groups them onto the branches that will
   become pull requests.
3. Build. Agents implement the tasks in parallel, each in its own git worktree. Each branch then
   runs through your repository's checks and, if you want, an automated code review. You get a list
   of what needs a human and, at the end, a proposal to push the branches and open the pull
   requests.

## Why

Give an agent a one-line feature request and it fills every gap with a guess: which table, which
retry policy, which team owns the deploy. The guesses surface late, as rework in review. fd3 moves
those decisions to the start, where you make them, and writes them into a document the later steps
read instead of your chat history. Each step hands the next one a file, so an implementation run
that stops halfway restarts from those files.

## How it works

```
  you type                          what happens                          what it leaves

  /fd3:build-spec <idea or plan>
        |-- interview      rounds of numbered questions you answer     notes file
        |-- write          turns your answers into a spec              the spec, in your repo
        '-- validate       checks every claim against the code and     a verdict at the end
                           fixes what facts settle (up to 3 passes)    of the spec
                                          |
  /fd3:split-to-tasks <spec>              v
        '-- cuts the spec into tasks, groups them onto branches,       tasks/NNNN-<slug>.md
            orders them by dependency                                   <spec>.split.md
                                          |
  /fd3:implement <tasks dir>              v
        |-- implement-run  (background) waves of parallel agents,      branches and worktrees
        |                  one worktree per task, merged into the       beside the repository
        |                  branch, then checks and code review
        |-- you decide the items only a human can settle
        |-- implement-run  (background, repair mode) applies your decisions
        '-- proposes push and pull requests; pushes only if you say yes
```

## Requirements

| Needed for | Requirement |
|---|---|
| Everything | Claude Code, and a git checkout of each repository the work touches, with an `origin` remote. The interview, validation, split and implementation each run `git fetch` first. |
| `/fd3:implement` | Dynamic workflows. They are available on paid plans and with Anthropic API access; on Pro, turn them on from the "Dynamic workflows" row in `/config`. They are off when `disableWorkflows` is `true` in your settings or `CLAUDE_CODE_DISABLE_WORKFLOWS=1` is set. Depending on your permission mode, Claude Code asks you to approve each workflow launch. |
| Opening pull requests | The `gh` CLI, logged in. fd3 runs `gh pr create` for each branch after you agree. |
| Documentation lookups | The context7 and firecrawl MCP servers. fd3's research sub-agent uses them as its sources for library and API documentation. |
| Automated code review (optional) | The [`code-review`](../code-review) plugin, version 0.4.0 or later. Earlier versions lack the skills fd3 calls; the review then returns no verdict and the branches stay `merged`. |

## Install

```
/plugin marketplace add grixu/cc-toolkit
/plugin install fd3@cc-toolkit
/plugin install code-review@cc-toolkit
```

The last line is optional; you need it only for automated code review.

## Commands

| Command | Use it when | Leaves behind |
|---|---|---|
| `/fd3:build-spec <idea, or path to a plan>` | You have an idea or a draft plan and want a checked spec. | A spec in your repository, with the interview notes and research in a git-ignored `<spec name>.session/` folder beside it. |
| `/fd3:build-spec <path to an existing spec>` | A spec exists but was edited after it was checked, or the code has moved on. fd3 skips the interview and checks the spec again. `split-to-tasks` sends you here when it refuses a spec. | The same spec with a new verdict. |
| `/fd3:split-to-tasks <path to spec>` | The spec's last verdict is `ready`. | A `tasks/` directory next to the spec, and `<spec name>.split.md`. |
| `/fd3:implement <tasks dir>` | You have a tasks directory. Run it again on the same directory to resume. | Branches, worktrees, updated task statuses, and a push and pull-request proposal. |

Two more entry points:

- `/fd3:grill-topic <topic>` runs only the interview. It ends with a notes file in the session's
  scratch directory, and nothing turns that file into a spec. Use it to stress-test an idea; use
  `/fd3:build-spec` to start a delivery.
- `/fd3:implement-tasks <dir>` is the skill `/fd3:implement` calls. The two do the same thing.

## Each step in detail

### 1. Build the spec: `/fd3:build-spec`

Interview. Before it asks anything, Claude checks what your idea or plan claims against the
repository, its existing specs and decision records, and the library versions your lockfile
resolves. Round 1 opens with every place the plan turned out to be wrong. Then Claude asks in
rounds: every question it can ask now without guessing your answer to another, numbered, each with
two or three options, their costs, and a recommendation. Answer by number; the next round follows
from your answers. Sub-agents look up facts; the decisions stay yours. The interview ends when
nothing is left to decide and you confirm the closing summary. That summary lists, separately, any
decision Claude made that you did not answer directly. If you end the session without confirming,
fd3 stops there.

Write. A sub-agent writes the spec from the confirmed notes, in the place your repository keeps its
specs or design docs. When the repository has no such place, the last interview round asks where.
The spec follows a twelve-section template: decisions, target architecture with a code for every
piece to build (`DB-1`, `API-2`), the work per repository, rollout phases, verification, and an
evidence table that backs each claim. Anything the interview could not settle goes in as a declared
gap with an owner.

Validate. A second sub-agent runs twelve checks over the spec and re-checks its evidence against the
code. It corrects what a fact settles, such as a stale `file:line` reference, and asks you only for
facts it cannot look up or for choices that would change the scope. It then appends a dated
evidence block to the spec, opened by a verdict line such as:

```
Verdict: ready — claims: 31 verified / 2 deferred / 0 blocked — spec 412 lines at this verdict
Checked at: origin @ 4f2a9c1
```

`build-spec` runs another pass while the verdict is `not ready` and a pass could still close what
remains, or while the last pass edited the spec, up to three passes. If the spec changes after the
final verdict, for example when it is moved, `build-spec` runs one more pass on those edits.

The questions that writing and validation ask, like the ones `split-to-tasks` and
`/fd3:implement` ask, arrive as multiple-choice prompts in batches of up to four, with the
recommended option first. Only the interview asks in prose rounds.

### 2. Split into tasks: `/fd3:split-to-tasks`

The split checks the spec's last verdict line first. When that line is missing, is not `ready`,
counts a blocked claim, or gives a line count that no longer matches the file, the split asks
whether to validate first (recommended) or split anyway. Choosing to validate ends the split and
names the route, `/fd3:build-spec <spec path>`. When `origin` has since changed a file the spec
cites, the split stops and names the same route. It never edits the spec.

It then cuts the work into tasks. A task never spans two repositories, two rollout phases, or two
owning teams in a monorepo. Tasks group onto branches: by default one branch per repository per
landing unit, and one pull request per branch. A path that needs an outside approval, such as one
`CODEOWNERS` assigns to another team, gets its own branch. A branch stacks on an earlier branch only
when it builds on that branch's work; otherwise it starts from the default branch. The split asks
its few judgment calls in one batch, for example whether to replace an existing `tasks/` directory,
then writes the task files and a report.

A task file holds frontmatter (repository, branch, its base branch, phase, dependencies, status)
and pointers into the spec by element code and section. It does not copy spec content.

### 3. Implement: `/fd3:implement`

Claude reads the task files, fetches every repository, and asks one batch of questions: whether to
run code review, which base branch to start from when your checkout sits on a feature branch, and
anything the task files leave unresolved. The answers are saved in `implement-answers.md`, so a
later run over the same tasks does not ask them again. Then it starts the `implement-run` workflow
in the background.

- Waves. Every task whose dependencies are finished runs at once, each by its own agent in its own
  worktree on a `task/<slug>` branch. At the end of a wave the task branches are merged into their
  target branch.
- Checks, one branch at a time. A sub-agent works out how the repository is checked (build,
  typecheck, lint, test), and the full set runs once on the untouched base so that failures already
  there are not blamed on your branch. A branch that changes how the repository is checked (a
  manifest, a CI workflow, a lint or test config) is examined again on its own tree. Each branch then
  runs the full set once, gets up to three fix rounds (each checked against its changes only), and
  runs the full set again at the end only when a fix moved the branch after that first run.
- Review (optional). After the checks pass, the `code-review` plugin reviews the branch with one
  agent per active lens, nine to twelve — or, when the change has at most three judged files and two parts, one
  agent running every active lens in turn. A repair's review is narrower: one agent checks the
  repair against the decisions it applied, and only the `correctness` and `security` lenses run. High and medium findings rated safe or structural, security
  included (each security fix in its own commit), findings in code the branch did not touch when
  their fix is rated safe, and `comment` findings rated safe are fixed automatically, and the fixes
  are reviewed again. Spec findings, security fixes that change who may reach what, fixes that would
  change behaviour the spec states, findings rated report-only, and anything the fixer left unfixed
  wait for you in the final report; they do not stop the branch. So do a real problem no review
  rule covers, a structural comment verdict (a comment MOVE), and a pointer to run
  `/security-review` on files the review skipped — that one is yours to run or dismiss, never a
  repair's. Decisions you took on an earlier
  report are passed to every reviewer and fixer, so a finding that would undo one is set aside. Answer `gated` instead of `yes` to have security fixes and findings
  in untouched code held for you, with the branch kept at `merged` until you settle them. `nit`
  findings, the lowest severity, are reported and never applied. With the `collegium` plugin
  installed, the run also asks which external reviews to add to each branch's first review: the
  Codex review (sends the change to OpenAI), the omp review (sends it to the providers Collegium
  maps for omp), both or none. Each adds up to 60 minutes, and one that fails is a skip.

When the run ends you get its report: task statuses, check and review results per branch, notes the
agents flagged, and the list of human-in-the-loop (HIL) items, meaning everything only a person can
settle: a manual step against a live system, a blocker an agent would not guess past, a merge
conflict. You decide those in one batch. A check that would not pass is diagnosed and sent to
a repair run without asking, unless the fix would change behaviour. Decisions an agent took inside
its task are kept and listed for the end. Claude then restarts `implement-run` for tasks your
decision unblocked, or starts it in repair mode to apply your decision to an existing branch, without
asking whether to. This repeats until every task is `done` or you stop.

Finally Claude gives one report and asks one batch: the pull requests (one per branch, with its
base branch, worktree path, tasks and title), the decisions taken for you with how to revert each,
and the open review findings. You say whether to push and which findings, if any, to repair first. From a branch's second repair
on, the recommendation is to push it as is; a third repair of one branch happens only when you name
it.
It pushes and runs `gh pr create` only after you agree; when the repository's own rules reserve
pushing to a person, it prints the commands instead. The same batch asks whether to remove the
worktrees and merged task branches now (recommended) or print the commands; a task branch with
commits its target lacks is never removed.

## Files fd3 writes

| Path | Written by | What it is |
|---|---|---|
| `<spec>.md` | build-spec | The spec. Each validation pass appends a dated evidence block and verdict line at the end. |
| `<spec>.session/` | build-spec | The interview's working files, moved out of the scratch directory: `notes.md` (the confirmed decisions), `question-ledger.md` and `research/` (the reports the interview and validation relied on). A `.gitignore` of `*` inside keeps the folder out of git; delete it once you no longer need the provenance. |
| `evidence/<section>.md` | build-spec | Evidence too long for a table cell, next to the spec. |
| `tasks/NNNN-<slug>.md` | split-to-tasks | One file per task, next to the spec unless you name another directory. Its `status:` field is the run's state; keep the directory until the run is over. |
| `<spec>.split.md` | split-to-tasks | The task table, the branch order per repository, and the coverage check. |
| `<repo>.worktrees/<name>/` | implement | The worktrees, created beside the repository, not inside it. |
| `<repo>.worktrees/.review/` | implement | The code-review working files and a `cr-report.md` per branch and pass. |
| `HIL_ACTIONS.md` | implement | The human steps in order, next to the tasks directory, for a run that waits days on people. |
| `implement-answers.md` | implement | The answers to implement's first question batch and the decisions later report rounds settled, next to the tasks directory. |

Until the spec is written, the interview keeps its working files (`notes/question-ledger.md`,
`research/`) in the session's scratch directory; writing the spec moves them into `<spec>.session/`.
Of what build-spec writes, only the spec and `evidence/` show up in `git status`.

Branches: one `task/<slug>` per task, plus the target branches named in the task files.

## What fd3 will not do

- Push or open pull requests without your explicit yes.
- Change the spec during the split or the implementation. A defect found there stops the step and
  is reported; a mismatch between the spec and what was built is put to you with
  `/fd3:build-spec <spec>` as the route that amends the spec.
- Copy the spec onto a work branch. The spec exists once, where `build-spec` wrote it, and every
  agent reads it there.
- Run two workflows at once. Only one `implement-run` runs at a time, in either mode, so only one
  build, lint and test pipeline runs on the machine.
- Mark a branch `done` when its review did not run, or when a `gated` review left findings for you.
  It stays `merged`.

## Internal parts

You do not call these. They are listed so you recognise them in the `/` menu and in run output.

| Name | Kind | Role |
|---|---|---|
| `write-spec` | skill, hidden from the `/` menu | Writes the spec from the interview notes. `build-spec` starts it. |
| `validate-spec` | skill, hidden from the `/` menu | Checks the spec and appends the verdict. `build-spec` starts it. |
| `implement-run` | workflow | Waves, merges, checks and review; in repair mode, applies your HIL decisions to existing branches and checks them again. It appears in the `/` menu as `/fd3:implement-run`; do not run it directly. |
| `fd3:researcher` | sub-agent | Looks up documentation and other external facts. |
| `fd3:toolchain-scout` | sub-agent | Finds a repository's build, typecheck, lint and test commands. |
| `fd3:ci-runner` | sub-agent | Runs those commands on a branch, or on the clean base for the baseline, and waits for each to finish. |

To test the two workflows without model calls, run `node --test 'plugins/fd3/tests/workflows/*.test.mjs'` from the repository root.

## Example

A typical sequence; the paths are examples.

```
/fd3:build-spec our retry strategy for the payment webhook
/fd3:split-to-tasks docs/specs/webhook-retries.md
/fd3:implement docs/specs/tasks
```

An interview question looks like this:

```
3. Where should retry state live? Today the worker keeps it in memory, so a pod restart
   loses the count and the job starts its retries from zero.
   - a) Redis, alongside the job queue — state survives restarts and is visible across
     workers; the cost is one more thing Redis has to stay up for. Recommended: the
     queue already runs on Redis, so this adds no new dependency to operate.
   - b) A column on the jobs table — no new infrastructure, but every retry becomes a
     write to what is already the busiest table in the system.
```

## Glossary

- Spec: the design document fd3 writes and checks. Every later step reads the spec, not the
  conversation.
- Element, element code: one thing the spec says will be built (a table, an endpoint, a job), with
  a permanent code such as `DB-1`. Tasks and checks refer to elements by code.
- Declared gap: something the spec could not settle, written down with who resolves it and where
  it blocks. It does not block validation; the split turns it into a task for that owner.
- Verdict: the line validation appends. `ready` means every claim is verified or is a declared gap
  with an owner.
- Rollout phase, gate: the spec orders the work into phases. A gate is a point where something
  outside the code has to happen before work continues, such as a deploy, a waiting period, or an
  approval.
- Landing unit: the consecutive phases up to and including a gate. Its tasks in one repository
  share a branch, which becomes one pull request.
- Stacked branches: a later landing unit's branch starts from the earlier one's, so its pull
  request targets that branch until the earlier one merges.
- Task: the smallest piece of work that can be checked on its own and leaves the repository
  mergeable. One task, one worktree.
- Operational task: a step done by hand against a live system, such as a console action or a CLI
  sequence, with no pull request. fd3 lists it; you do it and confirm.
- Wave: one round of parallel implementation, covering every task whose dependencies are finished.
- HIL item (human in the loop): anything the run stopped on because only a person can decide it or
  do it.
- Task statuses: `todo`; `in-progress`; `implemented` (code on the task's own branch); `merged`
  (code on the target branch, waiting for checks and review); `blocked` (needs a person); `done`
  (the branch passed its final checks, and its review when review is on, and nothing holds it;
  under review `yes`, findings left open wait in the run's report).
- Lens: one focus of the code review, such as security, performance or spec conformance. Each
  active lens is one review agent.
- Boy-scout finding: a review finding about code the branch did not change. fd3 fixes one
  automatically only when its fix is rated safe, and never under `gated`.
