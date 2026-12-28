# code-review

code-review is a Claude Code plugin that reviews a code change with up to fourteen focused reviewers
running in parallel, then merges what they find into one report grouped by file. After the report,
a short menu asks which fixes to apply. Nothing is edited until you choose, unless you turn on
[auto mode](#apply-fixes-without-the-menu).

## Why not just ask Claude to review?

A single "review this" prompt reads the change once, from one angle, and decides on the fly what
counts as a problem. This plugin instead:

- runs one reviewer per lens in parallel, each with its own written rule set (79 named rules plus
  14 comment rules), so every finding names its rule and runs are comparable;
- merges the findings centrally: duplicates collapse, and severities follow one fixed table;
- reads your project's conventions first, so a documented house style is not reported as a
  problem, and turns explicit rules in `CODING_STANDARDS.md` into findings;
- ends with an apply menu sorted by risk, and edits only what you select or what the auto level you set allows.

It reviews how code reads and is structured, whether it does what it evidently means to do,
whether the change agrees with its own docs, contracts and config, and whether it relies on
behaviour its dependencies or platform do not have, plus narrow security, performance and spec
checks, and, in a project that uses [hookify](../hookify/README.md), a check against its rules. Claude Code's bundled `/code-review` skill shares
this plugin's name; it is a single bug-hunting pass, where this plugin grades every finding
against a fixed rule.

## Install

```
/plugin marketplace add grixu/cc-toolkit
/plugin install code-review@cc-toolkit
```

## Requirements

- `git`. The change under review is read from git.
- `python3`. A bundled script finds the changed files and the base branch.
- `node`, optional. Bundled scripts cut the change into parts, measure how much of it each lens read,
  remember the last review of a branch, read the findings you dismissed, recognise a stack of
  branches, and read the results of your CI scanners. Without it the review still runs, its `Tally`
  says `Lines: not measured`, every review covers everything, dismissed findings come back, and
  `Static scanners` is missing.
- The `Agent` tool in your session. `/code-review:start-cr` runs its reviewers as sub-agents. Where
  that tool is missing, such as inside another agent or a workflow step, it says so first instead
  of passing off a single read as a full review.

## Quick start

Plugin commands carry the plugin's name as a prefix:

```
/code-review:start-cr                          # review the current branch's changes
/code-review:start-cr src/auth.ts src/billing/ # review these files or directories in full
/code-review:start-cr --base develop           # measure the change against develop
/code-review:start-cr --spec docs/feature.md   # also check the change against a local spec
/code-review:start-cr --pr 42                   # review GitHub pull request #42 against its base
/code-review:start-cr --stack                   # review a whole stack of branches at once
/code-review:start-cr --since-last              # only what changed since the branch's last review
/code-review:start-cr --auto                    # apply the safe fixes without asking
/code-review:start-cr --fullAuto                # apply the structural and security fixes too
```

With no paths, it reviews your branch's changes. It finds the base branch in this order: the
upstream branch, `origin/main`, `origin/master`, `main`, `master`, unless you pass `--base`. It sees
committed, uncommitted and untracked files. When you have both committed and uncommitted changes, it
asks whether to review the uncommitted ones, the committed ones, or both. When it finds nothing but
another base would show commits, as with a branch pushed to its own remote counterpart, it offers to
run again against that base.

On a branch cut from another branch that is not merged yet, it asks whether to review only this layer, everything
from the trunk up to it, or the whole stack. It finds the layers through `gh stack`, else through open pull requests, else through local branches,
and then it does not recommend an answer, because a branch you merged into yours looks like a layer too. A finding that a
layer above already fixes ends `(fixed in <branch>)` and is not fixed again. One whose lines a layer above rewrites ends
`(rewritten in <branch>)` and is applied only on your own yes. A layer whose parent was squash-merged is still
reviewed together with its parent's commits until you take in the trunk.

`--stack` reviews the whole stack at once, from the trunk to its top, with one set of reviewers, and groups the report by
layer. Fixes go only to the branch you have checked out. Fixes for the other layers are listed with their branch, because a commit
there means updating every layer above it. For someone else's pull requests it writes one draft for each, and posts them after one
yes. A defect that one layer adds and a later one fixes does not show. Your uncommitted work is not covered.

When it has reviewed the branch before, it asks whether to cover only the files that changed since then
or everything; `--since-last` and `--all` answer in advance. A review of what changed keeps the last
one's open findings in the report, marked `(from <date>)`, until the code shows them fixed. A rebase
makes nothing new, because the review compares each file's change. It covers everything again when the
project's conventions, the spec or the review's own rules changed. The history is one file per branch under
`~/.cache/code-review/`: findings with their text, and hashes instead of the code. A file unused for 60 days
is deleted.

When you leave a finding on purpose, name it and give the reason after the fixes, and later reviews keep it
quiet; see [Dismiss a finding](#dismiss-a-finding).

With `--pr <number>` it reviews a GitHub pull request's head against the PR's base, using `gh`.
When your checkout is not at the PR's head, it reviews and applies fixes in a detached worktree
next to the repository, and your checkout is never switched. When someone else authored the pull
request, it applies nothing: every finding is anchored to a line of the diff, a draft review in
English labels each one with a [Conventional Comments](https://conventionalcomments.org/) label
(`issue:`, `suggestion:`, `nitpick:`), and one question asks whether to post the draft as a single
comment review or keep it.

## The lenses

You do not pick lenses; the change decides. Nine run on any change of code, five depend on the
input or the project, and the report's tally lists any lens that did not run and why. A change of documents,
changesets or config data alone runs coherence only, which reads the code each claim describes
from the repository.

| Lens | Runs | Looks for |
|---|---|---|
| comments | always | Comments that narrate the code, cite tickets or other files, contradict or outlive the code, excuse a shortcut, hold a decision that belongs in an ADR, or are missing where a decision needs explaining. |
| readability | always | Nesting a guard clause would flatten, unnamed magic values, functions doing several jobs, helpers out of reading order. |
| naming & module | always | Names that hide intent, queries that change state, imports pointing the wrong way, helpers that duplicate one the repository already has, wrappers that only forward a call. |
| objects & patterns | always, except on a change of infrastructure code or style sheets only | Half-built objects, exposed internal collections, methods living on the wrong object, repeated type switches. |
| simplicity & types | always | Duplication that collapses into one shape, code longer than its idea, needless casts, dead code. |
| tests | the change includes test or source files other than style sheets | Tests that should not exist (a new unit spec bolted onto an untested file for a small change, an integration or e2e test that adds no scenario, tests of framework wiring, or outside the project's own test-scope rule), tests the change made obsolete, tests that mirror the implementation through mocks of the project's own code, scenario names that narrate calls, tests that duplicate another, tests that do not check what their name claims or would pass with the new decision reverted, and a security or contract guarantee, rollback path or spec criterion no test reaches. Doubtful cases come to you as candidates. |
| correctness | always | Conditions that pick the wrong branch, cases nothing handles, off-by-one bounds, swallowed errors, races on shared state, calls that break their callee's contract, computations that return the wrong value (two inputs that collide, a regex that matches too much, money in floats). |
| regressions | the change modifies or deletes a file, not only adds new ones | Behaviour the removed lines held that the new code drops (a guard, an error status, an accepted input, a side effect, a default, a callee swapped for one that handles errors differently), and unchanged callers of a modified function, component or route that now break: a new precondition, a changed return value, a lifecycle the caller does not provide. It reads those callers one hop out. |
| security | always | Secrets in source, injection, missing access checks, unvalidated input, insecure settings, exposed infrastructure, widened access, including in access policies, RBAC, `CODEOWNERS` and CI workflows. |
| coherence | always | Two artifacts that describe the same thing differently: docs or a changeset stating what the code does not do (including docs the change never touched that still name what it removed or renamed), an API contract, a committed generated client or a migration out of step with the code, a behaviour change with no changeset in a repo that uses Changesets, a config key the code reads that compose, Helm or a workflow does not set, one of several parallel paths skipping a shared step, a new enum member a sibling listing misses, code breaking a rule an accepted ADR or `CONTEXT.md` states. |
| assumptions | always | Code that relies on a library, runtime, CI or platform behaving in a way it does not: an option's real scope or default, an API the locked version lacks, a job reading a secret its environment does not grant, a test double the real dependency would not match. |
| performance | the change includes executable source (not tests, test helpers, `*.config.*`, infrastructure code, style sheets or `.sh`) | N+1 calls, parallel calls with no concurrency cap against a rate-limited service, unbounded fetches, blocking calls on async paths, wasted React renders, queries on unindexed columns. |
| spec | you name a spec with `--spec`, or accept the one the change carries | Spec lines nothing implements, implemented wrongly or only partly, behaviour the spec never asked for, and spec lines still describing what an approved departure replaced. Each met spec line is listed with the code line that meets it, so you can check the mapping. |
| hookify | the checkout has hookify rule files (`.claude/hookify.*.local.md` or `.claude/hookify.*.rule.md`) with an enabled `file` or `all` rule | Added lines that the project's hookify rules would have warned about or blocked, had every edit gone through the hooks. |

With a decision backend set (see [Skipping files a lens cannot judge](#skipping-files-a-lens-cannot-judge)),
some lenses also skip source files typed as tooling, migrations or presentation-only edits.

A security finding names where untrusted data enters and where it lands; a performance finding
names the loop, the call inside it, and the batch or limit API that exists; a correctness finding
names the input that takes the wrong path and what happens to it; a regressions finding names
what the old code guaranteed and the input that now gets a different result. A coherence finding quotes both
artifacts, each with its `path:line`, and what breaks between them. An assumptions finding names
the belief, the fact that contradicts it with its source (the dependency's installed code at the
version the lockfile pins, its own docs, or the platform's documented behaviour), and the input
and outcome on the changed path. A pattern alone is not a finding.

When the change itself contains a spec-shaped Markdown file (under `specs/`, `spec/`, `docs/adr/`
or `tasks/`, named `*SPEC*.md`, `*ADR*.md`, `*.spec.md` or `*-plan.md`, or under the
`plansDirectory` your settings name) and you passed no `--spec`, the review offers to
check the change against it, preferring a spec over a plan and a plan over an ADR. A plan you
approved earlier in the same session, in plan mode or as a numbered list, is offered after a spec
in the change: its file when plan mode wrote one, otherwise its text copied word for word into a
scratch file. When neither is there, it looks for a `SPEC.md` already in the repository that matches the branch's
name, then in the main worktree for a `SPEC.split.md` or task file that names the branch, and
offers the `SPEC.md` beside it. `--spec` takes a local file only. For a URL or a
ticket id, the review asks for a local path; it never fetches one.

## What you get

A report grouped by file. Code findings read `` `family` · rule · severity ``, where severity is
`high`, `medium` or `nit`. Comment findings read `` `comments` · R1–R14 · verdict ``, where the
verdict is one of:

- KEEP: the comment stays.
- REMOVE: delete it.
- REWRITE: replace it; the report gives the exact text. A comment that excuses a shortcut
  ("hacky but works") is reported only: fix the code, or state the constraint behind it.
- MOVE: move it to where the behaviour it explains lives, or into a new ADR when it records a
  decision other code must follow and the repository keeps ADRs.
- ADD: a missing comment that explains a decision.

An example report:

```markdown
## Code review — committed (base → HEAD), 3 files

**Conventions:** repo `CLAUDE.md` documents barrel exports as the public-API style, so `module` · barrel is not flagged here.
**Headline:** `checkout/total.ts` concatenates the request's coupon code into a raw SQL string at L72.

### src/checkout/total.ts
- `security` · injection-sink · high · L70, L72 — `couponCode` read from `req.query` at L70 reaches the raw `WHERE` string at L72 by concatenation → bind it as a query parameter
- `simplicity` · over-complex · high · L18, L34, L51 — three copies of the tier-discount branch drift independently → collapse into `discountFor(tier)` and call it at each site
- `readability` · magic-literal · medium · L22 — `0.1` carries the gold-tier rate with nothing naming it → name `GOLD_DISCOUNT_RATE`
- `comments` · R1 · REMOVE · L17 — "// multiply by the rate" restates the line beneath it → delete these lines

### src/checkout/receipt.ts
- `naming` · role-name · nit · L9 — `receiptArray` names the type instead of the role → `receipts`
- `comments` · R2 · ADD · L44 — the 250 ms retry gap is a gateway constraint no reader can infer → "// 250 ms — the gateway rejects retries closer than its own debounce window"

### docs/checkout-spec.md
- `spec` · missing-requirement · high · L14 — "A receipt lists the discount applied per line item" has no implementation in the diff → add the per-line discount to `Receipt`

**Not flagged:** `JSON.parse(raw) as Config` at L7 (boundary narrowing, not `needless-cast`); the exhaustive `default:` throw at L61 (defensive assertion, not `dead-code`).

**Spec met:**
- docs/checkout-spec.md:L8 — "The total applies the tier discount before tax" → src/checkout/total.ts:L51
- docs/checkout-spec.md:L10 — "A coupon code is case-insensitive" → src/checkout/total.ts:L68
- docs/checkout-spec.md:L12 — "The receipt shows the order number and the date …" → src/checkout/receipt.ts:L12
- docs/checkout-spec.md:L16 — "Prices are rounded to two decimals" → src/money/round.ts:L4 (already there)

**Tally:** 5 quality findings (3 high · 1 medium · 1 nit) · 8 comments (1 remove · 0 rewrite · 0 move · 1 add · 6 keep) · 3 files. Lenses: 13 of 14 (skipped: hookify — no hookify rule files). Lines: 214 of 214 changed lines read by every lens that owns them. Spec: 4 of 5 requirements met. Skipped: pnpm-lock.yaml (lockfile).
```

A report may also carry a `Boy-scout` block, with optional fixes in code the change did not touch,
and a `Reconciliation` line above it that counts how the reviewers' notes to each other were
resolved. `Static scanners` stands above the `Tally` when your CI runs a scanner the review
[can read](#what-it-reviews-and-what-it-skips). A clean change gets a one-line verdict, `Static scanners` if there is one, and the tally.

Right after the report, one menu asks what to apply:

- Safe fixes: mechanical edits such as blank lines, named constants, renames, guard clauses, and
  comment removals and rewrites.
- Walk the structural ones: one at a time, each with its own yes. Extractions, moves, splits, and
  every correctness, regressions, security, coherence, assumptions and performance fix that is not
  report-only.
- Boy-scout extras: fixes outside the change.
- Report only: change nothing.

The menu offers only the options that have findings, plus Report only. Security fixes are never in the safe batch.
Spec findings describe work to do, so they are report-only, with one exception: a verified
`wrong-implementation` that one edit fixes can be offered as a fix. After the edits, the project's build
and tests run once, and the wrap-up lists any approved fix that was skipped or could not be applied
as approved. When a fix removes a secret from the source, rotating that secret is still your job.

The same menu asks how to commit what lands: one commit per finding family, made as each family
lands (each security fix in a commit of its own); fixup commits onto the branch commits that
introduced the edited lines, when the branch has commits of its own; one commit for everything; or
nothing. Set the plugin option **Default commit mode** and the menu stops asking this; see the next
section. With `--pr` it then offers to push the commits to the pull request's branch, when that
branch is writable from here.

Before applying anything, the review saves the report and your selection to the session's scratch
directory, so a long apply walk survives a context compaction.

## Apply fixes without the menu

Auto mode replaces the menu with a level you set in advance. It is this plugin's own setting: Claude
Code's auto permission mode does not turn it on.

| Fix | `--auto` | `--fullAuto` |
|---|---|---|
| Safe fixes, and boy-scout extras of the same mechanical kind | applied | applied |
| Structural fixes, every security and correctness fix included, and structural boy-scout extras | listed, not applied | applied one at a time, no question |
| A verified problem that would get its own menu option | listed, not applied | applied |
| Fixes on lines a layer above rewrites | listed, not applied | listed, not applied |
| Report-only findings | listed, not applied | listed, not applied |

The flags work for one run. To turn auto mode on for every run, or to fix the commit mode, set the
plugin options (`/plugin` → code-review → configure):

| Option | Values | Default |
|---|---|---|
| **Apply fixes without asking** (`auto_apply`) | `off`, `standard` (as `--auto`), `full` (as `--fullAuto`) | `off` |
| **Dismissed findings directory** (`dismissals_dir`) | a path inside the repository | `.ai/code-review/dismissed` |
| **Default commit mode** (`commit_mode`) | `ask`, `family` (one commit per finding family), `fixup`, `one`, `none` (leave uncommitted) | `ask` |

A flag beats the saved level, so `--auto` lowers a saved `full` for that run. With both flags, full
wins. No flag turns a saved level off for one run.

The commit mode holds with and without auto mode. In an auto run, `ask` means `family`. On a branch
with no commits of its own, `fixup` becomes `family`.

When the commit mode comes from the option or from auto mode, a fix in a file that already had
uncommitted changes is applied but not committed, so your unfinished work never lands in a review
commit. The wrap-up names those files.

Auto mode answers only the question of which fixes to apply. The review still asks about the scope,
how much of a stack to review, a spec it found, what to cover when it has reviewed the branch before, external reviews, a lens that
failed, and pushing under `--pr`. As the
reviewer of someone else's pull request it still edits nothing, and when you choose to review such a
branch's local changes instead, the menu comes back. It learns whose branch it is from `gh`: when
that check fails, the review says so and applies fixes as on your own branch. The build and tests run once, after the commits of the family
and fixup modes are made: when they fail, the review reports it and reverts nothing.

## Dismiss a finding

After the fixes, one question offers to dismiss findings you left. Each dismissal needs your reason and becomes
one file in `.ai/code-review/dismissed/` (option `dismissals_dir`), committed like the fixes. A finding you only leave
unselected is not dismissed. The question does not come up in an auto run or for someone else's pull request.

- It counts at once in your own reviews of this branch and of the layers above it, and in everyone's once it is
  merged into the base branch and their branch contains that merge. Entries are read from the base commit, so a pull
  request cannot silence its own review. In a stack they are read from the trunk, because the layers below are not
  merged either.
- `security` and `spec` findings cannot be dismissed, nor one under a project rule named after a secret, a password
  or a token, because the entry would copy the line. A `correctness`, `regressions`, `coherence` or
  `assumptions` one comes back as soon as its code changes.
- It lasts 180 days, or until its file or rule is gone (a rule of your own project is not checked). The report names an entry that stopped counting.
- Scanners never see the dismissals. The merge moves a match to `Not flagged` with the entry's id, and the `Tally`
  says `Dismissed earlier: <n>`.

`/code-review:dismissals` lists them, renews the expired ones and deletes those you pick.

## Customize with your project's rules

The review reads your conventions before it judges anything. Two kinds of files matter.

Files that create findings: `CODING_STANDARDS.md` at the repository root (committed) and
`CODING_STANDARDS.local.md` beside it (personal; add it to `.gitignore`). Both apply; where they
disagree, the `.local` file wins for that statement. Only the pair at the root counts. An explicit
rule such as "Domain services MUST NOT import from `infra/`" becomes a `standards` finding that
quotes it. Severity follows the rule's keyword:

| Keyword | Severity |
|---|---|
| MUST, MUST NOT, NEVER, ALWAYS | high |
| SHOULD, or no keyword | medium |
| MAY, prefer, consider | nit |

Vague prose such as "write clean code" creates nothing. Rules about formatting, whitespace, import
order and quotes are skipped when a formatter or linter config sits at the repository root
(`.prettierrc*`, `biome.json`, `eslint.config.*`, `.eslintrc*`, `.editorconfig`, `ruff.toml` or a
`[tool.ruff]` table in `pyproject.toml`, `.golangci.yml`, `rustfmt.toml`, `phpcs.xml`,
`.php-cs-fixer*`), because the tool enforces them.

Hookify rules create findings too. When the checkout keeps hookify rule files in its `.claude/`
directory, the hookify lens replays every enabled `file` and `all` rule over the diff, the way
hookify's hooks check each edit, and quotes the rule's message in the finding. A `block` rule's
finding is high and a `warn` rule's medium. A `.local.md` rule with `enabled: false` switches off
the team rule of the same name, as it does at runtime. `bash`, `prompt` and `stop` rules, rules in
`~/.claude/`, and conditions on anything but the file path, the added text and the removed text
are left out, because a diff cannot show them. A rule whose only condition is the file path is
raised only when the added lines do what its message warns against.

Decision records create findings too: the coherence lens flags code that breaks a rule stated by
an accepted ADR, `CONTEXT.md`, or a decision document in the change, and quotes the rule. Other
design notes and plans only raise it as a candidate the merge decides.

Files that only silence findings: `CLAUDE.md` and `AGENTS.md` (at the root and in every directory
down to the reviewed file), `CONTRIBUTING.md`, `.cursor/rules`, and `.claude/rules/*.md`. When one
of them documents a style, the review stops flagging it. When two project files disagree, the more
specific one wins, and the report names the conflict on its `Conventions` line. One exception: a
`CLAUDE.md` or `AGENTS.md` sentence about how the code beside it behaves at runtime, such as "fails
open", that the change breaks reaches the merge as a candidate, never as a graded finding on its own.
A second exception: an explicit rule in one of these files about what the project tests, such as "no
unit specs for components", may raise `tests` · unwarranted-test against a new test it rules out.

## Skipping files a lens cannot judge

With the **Decision backend** option set (see the table in the next section), a decision model
types each changed source file before the lenses start. It is sent the file's path, its diff and
its first 60 lines, and answers whether the file is UI, server or database code, developer
tooling, a migration, and whether its diff changes only markup, styling or text. A lens then
skips the source files whose type its rules cannot fire on:

| Lens | Skips source files typed |
|---|---|
| correctness, regressions, security, assumptions | presentation-only (a diff of markup, styling or text that adds no raw-HTML output) |
| performance | tooling (build, lint and test config, dev scripts, codegen), presentation-only |
| objects & patterns | migrations |

A lens left with no files does not run, and the tally says why (`security — presentation-only
files only`). A file is skipped only on a confident answer: a file the model is unsure about, or
could not answer for, goes to every lens as before. UI, server and database types never skip a
file; they are recorded for later tuning. Tests, infrastructure code, pipelines, documents and
config data keep their path rules. The eval behind the threshold is in `evals/change-types/`.

## Fewer questions in the structural walk

When you pick **Walk the structural ones**, `/start-cr` asks about each fix before it applies it.
A decision model can answer the questions you would only wave through. Set the plugin option
**Decision backend** (`/plugin` → code-review → configure); the same setting types files for the
lenses, as the previous section describes:

| Value | What happens |
|---|---|
| `off` (default) | Every lens reads every file and every fix gets its own question. Nothing is sent anywhere. |
| `typesafe` | TypeSafe Jev decides. Needs `TYPESAFE_API_KEY`. |
| `gemini` | Gemini Decision decides. Needs `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY`. |
| `auto` | Uses Jev when `TYPESAFE_API_KEY` is set, otherwise Gemini. |

API keys come only from environment variables: `TYPESAFE_API_KEY`, and `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY`. Export them before you start `claude`, for example in your shell profile.

`auto` puts Jev first because it scored better in both evals. On walk fixes it answered 36.4% without a question against Gemini's 28.8%, at one wrong, leaving one run out. On change types, on the dev set, it removed 68 lens-file pairs rightly and 12.67 wrongly, Gemini 72 and 62.

For each fix the model is sent the report bullet, the finding's lines with 12 more on
either side, their diff hunk, the list of changed file paths and the report's scope and
conventions lines. It answers two
questions: does the fix need a fact the review cannot know (a migration's state, a business
rule), and is there another remedy that would behave differently. When both answers are no,
the fix is applied without a question; otherwise you are asked as before. `security`, `spec`
and boy-scout fixes are always asked, and so is any fix the model could not decide. The
wrap-up lists the fixes applied this way, with the backend that decided them.

The thresholds come from 209 recorded walk decisions. Gemini settled about a third of them
without applying a fix its owner had declined; Jev settled a similar share but applied two
declined fixes. The eval that measures this is in `evals/apply-decision/`.

## External reviews through Collegium

With the [collegium](../collegium/README.md) plugin installed, a review can add up to two outside
readers that judge the same change beside the Claude lenses:

| Review | Needs in Collegium | Sends the change to | Plugin option |
|---|---|---|---|
| Codex | Codex enabled | OpenAI | **Codex review through Collegium** (`collegium_run`) |
| omp | omp enabled, with its providers mapped by `/collegium:config` | the providers mapped for omp, such as MiniMax, Z.ai or OpenAI | **omp review through Collegium** (`omp_run`) |

Each option takes the same values (`/plugin` → code-review → configure), and each review is decided
on its own:

| Value | What happens |
|---|---|
| `ask` (default, also when never saved) | When the Collegium tools are present, `/start-cr` asks once per review whether to add it; with both on `ask`, both questions come together. Without the tools it asks nothing and runs neither. |
| `always` | Every review adds it without asking. When the Collegium tools are missing, the report says why it did not run. |
| `never` | Not run, no question. |

Each external review starts together with the lens scanners, runs read-only in the checkout under
review (the pull request's worktree with `--pr`), and the merge waits for it, up to 60 minutes.
Collegium chooses its model. It gets the same scope, conventions and standards as the lenses, the
change as a diff file, and the plugin's family and rule table, and answers in a fixed schema. A
finding that names a row of that table is merged and re-graded like any lens finding, and one that
lands on the same code as a Claude lens or as the other external review counts as independent
agreement; anything else is a candidate the merge decides.

Neither is a lens: neither is counted in `Lenses: L of A`. The report's tally names each that
delivered, and each that failed, timed out or could not start with its reason, such as
`External review: codex · skipped: omp — <reason>`. The review goes on without a skipped one: it
never triggers the menu a missing lens does.

Automated workflows turn them on with `cr-prepare --codex` and `--omp`. Under the Codex CLI
neither exists and neither is offered.

## What it reviews and what it skips

Reviewed: source files with the extensions `.ts .tsx .mts .cts .js .jsx .mjs .cjs .py .go .rs .java
.kt .swift .c .cpp .h .rb .php .vue .svelte .astro .html .scala .cs .sh`, style sheets (`.css .scss
.sass .less`), plus Terraform, Dockerfiles, Helm charts,
compose files and other infrastructure-as-code. Tests get every lens except performance;
infrastructure code also skips objects & patterns, and style sheets skip tests, objects & patterns
and performance. Access policies (`*.rego`,
`*.cedar`, Cerbos and Kubernetes RBAC manifests, IAM policy files), `CODEOWNERS` and CI workflow
files are reviewed by the security, assumptions and coherence lenses only, plus hookify when it
runs.

Skipped, and listed on the report's `Skipped` line: JSON, lockfiles, generated or minified files
(committed coverage and test reports included), Markdown and other docs, `.txt`, `.sql` and `.prisma` files, other static
config (`.yaml`, `.toml`, `.ini`, `.env`), and license headers. A file type on neither list is
skipped too, with the reason `unlisted type`. Two lenses read them anyway, three in a project with hookify rules. Coherence judges every skipped file except
dismissals, lockfiles, generated output and real `.env` files, because a README, a migration or a compose file
is one side of the disagreements it looks for; a real `.env` it only Greps for key names, never
reading a value. The spec lens, with a spec given, maps the spec against every changed
file but dismissals, skipped and policy files included, because a workflow or a manifest is often what a spec
line describes; a real `.env` it too only Greps for key names. The hookify lens, when it runs,
checks the same files coherence reads against your hookify rules, since a rule can target any
path.

Limits:

- It is not a security audit. The security lens reads source, policy and CI workflow files for
  the problems listed above. It does not scan dependencies, `.env` files, lockfiles or action
  pinning; run Claude Code's `/security-review` for those. When the project's own GitHub workflows run
  Gitleaks, zizmor or OSV-Scanner, the report lists what they found in the changed files, under
  `Static scanners`. It reads their results through `gh` and runs none of them. With OSV-Scanner results
  for the reviewed commit, the report no longer sends you to `/security-review` for dependencies.
- The correctness, coherence and assumptions lenses read; they never run the code. A claim that
  needs a run to settle comes back marked `(verify)`.
- The assumptions lens reads the installed dependencies. In a checkout with none it uses the main
  worktree's install when the lockfile pins the same version, and otherwise marks the claim
  `(verify)`.
- The rules are written for imperative and object-oriented code, mostly JavaScript and TypeScript.
  A rule with no counterpart in a language is cleared, not forced: wasted-render applies only to
  `.tsx` and `.jsx`, blocking-in-async only to Node and Python asyncio, and infrastructure code
  skips the module, object, pattern, test and cast rules.

## Internal parts

Three skills split `/code-review:start-cr` into steps for automated workflows, which cannot answer
questions or start sub-agents of their own. They are internal: hidden from the `/` menu, called by
the `fd3` plugin's implementation workflows, and not meant for you to run. `/code-review:start-cr`
uses `cr-scan` too: it writes the same context directory itself and runs each lens as the
`code-review:scanner` agent, which has only the tools a lens needs and loads no `CLAUDE.md`.

| Skill | Arguments | Writes |
|---|---|---|
| `code-review:cr-prepare` | `--base <ref> --out <dir> [-C <checkout>] [--spec <path> [--spec-focus <codes>]] [--codex] [--omp] [--since-last]` | `scope.json`, `conventions.md`, `standards.md`, and the change cut into `parts/` with its index `parts.json` |
| `code-review:cr-scan` | `--lens <lens>[,<lens>…] --context <dir>`: one agent per active lens, or one agent judging a comma-separated list in turn; `--lens codex` and `--lens omp` each run an external review in an agent of its own, never inside a list, even though `cr-prepare` lists them on its `active:` line | `<lens>.md` per lens, `codex.md` and `omp.md` for the external reviews |
| `code-review:cr-merge` | `--context <dir>` | `cr-report.md`, and returns each finding with its fix risk: `safe`, `structural` or `report-only`, plus the real problems no rule names and the files left to `/security-review` |

`--spec-focus "DB-1,D3"` names, by element code or decision id, the part of the spec a change
implements; it needs `--spec`. The spec and correctness lenses then judge the change against those
elements first and read the rest of the spec only where those elements point or the diff reaches,
and the spec lens counts only the focused requirements and calls any other behaviour unasked.

A cr-scan list trades isolation for cost. Every cr-scan agent pays the same start-up reading
before it judges a line, which is most of the cost on a change of a few files; one agent judging
a list pays it once, but its later lenses read the change with the earlier lenses' work in context,
and the lenses run in turn rather than in parallel. The caller decides: a list for a small change,
one agent per lens for a large one. Each lens in a list still writes its own `<lens>.md` and gets
its own closing block, in the listed order, so `cr-merge` works the same either way.

They review committed changes only, never edit the checkout, and never ask anything. An empty
change or a lens that did not report comes back as a status (`empty`, `incomplete`), never as a
clean review.

## Codex

The plugin also installs in the [OpenAI Codex CLI](https://github.com/openai/codex), tested on
codex-cli 0.165.0. It needs the same `git` and `python3`, plus the optional `node`. From your shell:

```
codex plugin marketplace add grixu/cc-toolkit   # --ref <branch> installs from a branch
codex plugin add code-review@cc-toolkit
codex plugin list                               # check that it is installed
```

To work on a local checkout, add its path as the marketplace instead. After an edit, run
`codex plugin add code-review@cc-toolkit` again, which refreshes the installed copy, and start a
new session.

In Codex, a skill is mentioned with `$`:

```
$code-review:start-cr [--base <ref>] [--pr <n>] [--spec <path>] [--stack] [--since-last | --all] [--auto | --fullAuto]   # --pr needs network, see limits
```

`start-cr` and `$code-review:dismissals` run only when you mention them. The headless `$code-review:cr-prepare`, `cr-scan` and
`cr-merge` are mention-only too, for workflows that drive them.

Codex reads the same `.claude-plugin/marketplace.json`, and this plugin's
`.codex-plugin/plugin.json` points it at `codex/skills/` instead of the Claude Code skills. Each
skill there is a thin adapter: it loads `codex/host.md`, which maps Claude Code's mechanics
(plugin root, `$ARGUMENTS`, tool names, questions, sub-agents, the `.env` key-names-only rule,
commits under the sandbox) to Codex's, then follows the Claude Code command or skill unchanged, so
the lens rules have one source.

Limits under Codex:

- Scanners run as Codex sub-agents, so the lenses run in waves. How many run at a time depends on
  which multi-agent version Codex selects for the model: six under v1, or the session's slots
  minus one under v2, three by default. Raise the cap with
  `agents.max_concurrent_threads_per_session` in `config.toml`.
- `request_user_input` is unavailable in Default mode, so questions and the apply menu come as
  numbered chat messages. Answer in your next message.
- The plugin options do not exist in Codex, so only `--auto` and `--fullAuto` turn on auto mode,
  and an auto run commits per family.
- Under `codex exec`, every question, the apply menu included, stops the run and nothing it gates
  is applied. `--auto` and `--fullAuto` skip the menu, and when the sandbox refuses their first
  commit they leave all the fixes uncommitted instead of stopping. Answer with `codex exec resume <id> "<answer>"`. `resume` takes no `-C` or `-s`; set
  the sandbox with `-c sandbox_mode=...`.
- The `workspace-write` sandbox keeps `.git` read-only and blocks the gpg-agent socket, so a commit
  mode stops and asks instead of committing. Adding `<repo>/.git` to
  `sandbox_workspace_write.writable_roots` fixes only the read-only `.git`; signed commits still
  fail. Approve running the commit outside the sandbox when Codex asks (interactive runs only), or
  choose "Leave uncommitted". The plugin never turns off commit signing or hooks.
- `--pr` and the check for someone else's pull request need network access for `gh` and
  `git fetch`, a writable `.git`, and, for `--pr`, a writable directory beside the repository for
  the PR worktree. `workspace-write` gives none of them, and this path is untested under Codex.
  When the check cannot run, the review says so in one line, and an interactive run asks to
  escalate first.
- `workspace-write` has no network, so the results of your CI scanners can't be read and each one is
  listed as skipped.
- Scanner sub-agents get Codex's full toolset, since Codex has no per-agent tool list like
  `agents/scanner.md`'s, so a Scanner editing nothing rests on its prompt alone. This is an
  accepted difference.
- Claude Code's `/security-review` and `/code-review` do not exist in Codex and are never offered.
- The Decision backend is a Claude Code mod setting, so under Codex no file is skipped by type and
  every structural fix in the walk is asked one at a time.
- Cost, as an indicative figure from one measurement (2026-10): a full review of a one-file change
  with ten lenses took 3.5–4 minutes, about 5M input tokens (about 95% cached) and 20k output
  tokens.

## Development

- `evals/`: a promptfoo eval suite, used for development. See `evals/README.md`.
- `CONTEXT.md`: the plugin's glossary.
- `docs/adr/`: the design decisions behind the lens split, the active lens set, the coherence
  and assumptions lenses, the hookify lens, the numbered parts, the review history, dismissals and stacks.
