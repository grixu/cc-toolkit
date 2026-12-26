# dev-kit

dev-kit takes over five chores that interrupt work on a GitHub repository: fixing a red CI run, driving a pull request through review until it is green, checking whether a dependency upgrade breaks your code, opening a pull request with a filled-in description, and merging the base into your branch with its conflicts resolved. Each skill does the whole job, including commits and pushes where you allow them, and ends with a short report.

## Install

dev-kit is a Claude Code plugin. Add the `cc-toolkit` marketplace once, then install the plugin:

```
/plugin marketplace add grixu/cc-toolkit
/plugin install dev-kit@cc-toolkit
```

This also installs two plugins `pr-open` calls: `code-story`, which builds the code story linked from the PR, and `anti-slop`, which cleans the description's prose. dev-kit does not load while either is disabled.

## Requirements

- The GitHub CLI `gh`, logged in (`gh auth status`) with access to the repository. Every skill calls it. A `## Proof` section in `pr-open` needs `gh` 2.99.0 or later, the first with `--attach`; an older `gh` fails `gh pr create` on that flag.
- A GitHub repository. `ci-fix` and `pr-shepherd` handle GitHub Actions runs and GitHub check runs only.
- To push a fix to a file under `.github/workflows/`, a token with the `workflow` scope.
- For `pr-shepherd`: Claude Code's built-in `/loop`. Without it, `pr-shepherd` runs one round and tells you the loop could not start.
- Optional, for `dep-upgrade-check`: the firecrawl and context7 MCP servers, which it uses to find migration guides. Without them it still reads GitHub releases, changelogs and guide files in the package's repository, then fetches the guide the release notes link to, and reports a guide it could not find as `no guide found`.
- Optional, for the proof and the code story in the pull request's **Artifacts** tab: the [`github/gh-pr-artifact`](https://github.com/github/gh-pr-artifact) extension (`gh extension install github/gh-pr-artifact`). See [Pull request artifacts](#pull-request-artifacts).
- Optional, for the risk assessment in `pr-open`: a [TypeSafe](https://docs.typesafe.ai/introduction) API key, a [Gemini Decision](https://aistudio.google.com/docs/decisions-api) key, or both, and Claude Code v2.1.287 or later, which loads the plugin's mod. See [Risk assessment](#risk-assessment).

## Skills

Run a skill with `/dev-kit:<skill>`, or describe the task ("CI is red on this PR", "will bumping vite to 7 break us?") and Claude picks the matching skill.

### ci-fix: fix a failed CI run

Use it when a GitHub Actions run, job or check has failed. Pass a run, job, PR or commit URL, a run ID, a PR number, or nothing for the current branch:

```
/dev-kit:ci-fix https://github.com/owner/repo/actions/runs/123456
/dev-kit:ci-fix 42
/dev-kit:ci-fix
```

It reads the failed logs and the workflow file, finds the change that caused the failure, reproduces it locally, fixes it, and runs the same command again to confirm the fix. It makes one commit per root cause and asks before pushing.

- A transient failure (lost runner, network timeout, rate limit) or a flaky test gets one rerun instead of a code change. A test whose subject the branch changes counts as flaky only after it passes locally twice; a rerun without a local run is reported as an unverified flake.
- An environment problem (missing secret, expired credential, permission, billing) is reported for an admin, not patched.
- It works only in a local clone of the failing repository, and asks before switching to the run's branch.
- It asks you before it skips, loosens or removes a check. Aligning an assertion with a documented contract is a fix, and the commit quotes the contract line.
- It never merges or rebases the base into the branch, resolves conflicts, force-pushes or edits the pull request unless you name that action.

When the cause is already fixed on the branch but no new run will come (a path filter, a deploy workflow), it reports `nothing-to-fix` and names the `gh workflow run` command for you; it never dispatches a deploy itself.

Output: a `ci-fix result` block with the status (`fixed`, `rerun`, `nothing-to-fix`, `not-fixable` or `blocked`), the cause, the commits, how the fix was verified, whether it was pushed, and what is left for you.

### pr-shepherd: drive a pull request to green

Use it when your branch has an open pull request and you want CI fixed and review comments handled without watching it. Pass several pull request numbers to shepherd a stack:

```
/dev-kit:pr-shepherd
/dev-kit:pr-shepherd 101 102 103
```

Running it authorizes commits and pushes to the pull request's branch, and counts as the per-branch push consent a repository rule reserving `git push` for humans asks for. Outside the stack merges below and the conflict option, it never merges or rebases the base into the branch, resolves conflicts, force-pushes, or closes, reopens or edits the pull request unless a later message of yours names that action. It starts a self-paced `/loop`, and each round does the following:

- It hands every red check to `ci-fix`, which may push without asking; it never fixes or reruns CI itself. A red check that is not required gets one `ci-fix` run; if it stays red, the report lists it for you instead of holding the loop.
- It judges each open review comment on its merits. For a comment it agrees with, it makes the change, commits and pushes it, replies `Fixed in <sha>`, and resolves the thread.
- It answers a comment it disagrees with, or a question, with evidence and an @-mention of the author. It resolves bot threads after replying and leaves human threads for the reviewer to resolve.
- A comment whose fix is a trade-off only you can make (security posture, scope), or two reviewers asking for incompatible changes, is put to you: it describes each option and its cost, recommends one, then asks you to choose. It applies your choice and replies in the thread. If you dismiss the question or keep it for yourself, it posts nothing, does not ask again, and the report lists the thread.
- In a stack, each pull request gets its own worktree. A fix lands on the lowest branch that owns the code and reaches the branches above it by a plain merge of each base into its child, never a rebase; it never merges the default branch in.
- It waits 5 minutes while checks run, and 30, then 60 minutes while it waits for reviewers.

Apart from those decisions, it never asks you anything mid-run; while a decision question is open, the loop waits for your answer. It stops and reports when any of these happens:

- Every required check is green and no review thread is open (success).
- The branch has no open pull request, uncommitted changes to tracked files or unpushed commits, or has diverged from the remote.
- GitHub reports the pull request as conflicting. It still handles the review threads and pushes, then stops and names the conflicting files; running it again before you resolve the conflict stops the same way. The report suggests [`merge-in-head`](#merge-in-head-merge-the-base-into-your-branch) to resolve it. With the **Resolve conflicts while shepherding** option on (`/plugin configure dev-kit@cc-toolkit`), it runs `merge-in-head` itself, pushes the merge and keeps going; it stops only when that merge fails, when the same pull request conflicts again after two merges, or when the conflict sits on a branch it does not shepherd.
- `ci-fix` reports a failure it cannot fix, or the same check is red again after two fix or rerun cycles, whichever step made them.
- Every required check is green and every remaining thread waits on a human who has not replied for 24 hours, already holds two of its rebuttals, is a decision you kept for yourself, or cannot be replied to.
- It has run 48 rounds.

Output: a final report listing the commits pushed, the threads fixed, answered or rebutted (with links), and everything left for you.

### dep-upgrade-check: will this upgrade break us?

Use it before you merge a dependency bump, including Renovate and Dependabot pull requests. Pass a package with a version, a package alone for its latest release, or a pull request URL:

```
/dev-kit:dep-upgrade-check vite@7
/dev-kit:dep-upgrade-check zod
/dev-kit:dep-upgrade-check https://github.com/owner/repo/pull/42
```

It starts from the version your lockfile resolves today and lists every change up to the target from release notes, changelogs, migration guides and package metadata (`exports`, `engines`, peer dependencies). For a pull request, it also checks whether the lockfile now holds old and new copies of the package side by side. It then checks each change against the places your code uses the package. It works with pnpm, npm, yarn, Python, Go, PHP and Rust projects, container images and GitHub Actions. For a pull request, it also reads the pull request's CI result; a runner failure in a setup or cleanup step after the tests passed counts as neither for nor against the upgrade, and it suggests a rerun.

Before the compatibility work, it checks the target's security record in [OSV.dev](https://osv.dev) and the GitHub Advisory Database, for the target and for every new or changed transitive version the upgrade brings in:

- **blocked**: malware, a version the registry has taken down, or a version younger than its release-age cooldown. A recent version passes when it fixes a moderate-or-above vulnerability of the version it replaces. The report names the lowest safe version instead.
- **escalated**: a known vulnerability of moderate severity or above. The check reports whether your code uses the vulnerable function, but that never lowers the severity: it asks you to accept the risk, switch to the lowest safe version, or hold.
- **clear**: neither.

The cooldown follows your repository's own policy, so a check does not block what your dependency bot already waited for:

- **Renovate**: `minimumReleaseAge`, top level and per `packageRules` entry. The check evaluates the update type, package name, datasource, manager, dependency type and file name matchers. A rule with a matcher it cannot evaluate, such as `matchCurrentVersion`, counts at the stricter of its value and the one it overrides. An explicit `null` means no cooldown; a configuration that never sets `minimumReleaseAge` falls through to the sources below. Presets in `extends` are not resolved, except the 3 days on npm that `config:best-practices` adds.
- **Dependabot**: the `cooldown` block of the matching `updates` entry, or Dependabot's own 3 days without one.
- **pnpm**: `minimumReleaseAge` in `pnpm-workspace.yaml`, with `minimumReleaseAgeExclude`.
- **None of them**: 7 days.

For a pull request the configuration is read from the base branch, so a pull request cannot lower its own cooldown. The report names the value and its source, such as `cooldown 3 days (renovate.json packageRules[2]: matchUpdateTypes patch)` or `cooldown 7 days (default)`.

Package names are sent to api.osv.dev, api.github.com and api.deps.dev. Packages from a private registry are never sent and are listed as not checked. On a pull request it always posts one security comment with the outcome, the advisories and your decision, and updates that comment on a re-run.

The check is otherwise read-only: it changes no manifest, lockfile or source file. When the result is not `safe`, or questions remain open, it offers to install and build the upgrade in a throwaway git worktree, and runs that build only if you agree. Anything else that downloads and runs third-party code, such as pulling and running a container image, is offered the same way.

Output: the security outcome with its advisory table, a verdict (`safe`, `safe with changes` or `breaking`; marked `provisional`, at the worst value still possible, while an open question could change it), a table of affected changes with `file:line` locations and the fix for each, the open unknowns, and the sources it used. If you then ask it to apply the upgrade, it applies the fixes from the table and runs your checks: in your working tree for a package and version, or for a pull request on its branch in a separate worktree, committed locally and pushed only when you say so. It warns that Renovate and Dependabot drop commits that are not theirs when they rebase, and names the bot setting that would make the commit unnecessary.

Every run ends with a `dep-upgrade-check-result` block (`status`, `security`, `verdict`, `provisional`, `decision`, `decision_carried`, `units`, the two comment URLs, `reason`) that a script can parse. `decision` always holds the decision itself, such as `accepted` or `hold`, and `decision_carried` says whether it came from an earlier comment. A CI gate passes on `status: done`, `security` `clear` or `escalated`, and `decision` `accepted` or `n/a`, whether the decision was carried or not.

#### Unattended, in CI

Add `unattended` after the pull request URL, or run it where `GITHUB_ACTIONS=true`, and the check never waits for a person:

- Where it would ask, it stops with `status: stopped` and the reason: no input, or a pull request from another repository.
- An escalated outcome gets no question. The security comment goes up at once with the decision `pending`, and a maintainer decides by running the check on the pull request in their own session. When a later run finds the same packages, targets and advisories, it keeps the decision the maintainer recorded.
- It reads the CI checks once and reports a running check as pending. It never installs or builds the upgrade, and never applies it.
- It posts the full report as a second comment next to the security comment, and a re-run updates both.

A reference job for Renovate pull requests, pinned to a cc-toolkit commit:

```yaml
name: dependency check
on:
  pull_request:
    types: [opened, synchronize, reopened]
permissions:
  contents: read
  issues: write
  pull-requests: write
  checks: read
  actions: read
concurrency:
  group: dep-upgrade-check-${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  dep-upgrade-check:
    # The pull request's author, not github.actor: a maintainer's push to the branch changes the actor.
    if: >-
      github.event.pull_request.user.login == 'renovate[bot]' &&
      github.event.pull_request.head.ref != 'renovate/lock-file-maintenance'
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v6
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          path: repo
      - uses: actions/checkout@v6
        with:
          repository: grixu/cc-toolkit
          ref: <cc-toolkit commit SHA>
          path: cc-toolkit
      - uses: pnpm/action-setup@v4
        with:
          version: 10
      - name: Check the upgrade
        working-directory: repo
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
          CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: 1
          GH_TOKEN: ${{ github.token }}
          PR_URL: ${{ github.event.pull_request.html_url }}
        run: |
          pnpm dlx @anthropic-ai/claude-code@<version> -p "/dev-kit:dep-upgrade-check $PR_URL unattended" \
            --plugin-dir ../cc-toolkit/plugins/dev-kit \
            --plugin-dir ../cc-toolkit/plugins/code-story \
            --plugin-dir ../cc-toolkit/plugins/anti-slop \
            --permission-mode dontAsk \
            --strict-mcp-config \
            --setting-sources user \
            --max-turns 80 \
            --output-format json > ../result.json
          block="$(jq -r .result ../result.json | sed -n '/^```dep-upgrade-check-result/,/^```/p')"
          printf '%s\n' "$block" >> "$GITHUB_STEP_SUMMARY"
          jq -e '(.permission_denials // []) | length == 0' ../result.json
          grep -qx 'status: done' <<< "$block"
          grep -Eqx 'security: (clear|escalated)' <<< "$block"
          grep -Eqx 'decision: (accepted|n/a)' <<< "$block"
```

- Check out the base commit. On `pull_request`, `actions/checkout` defaults to the merge commit, whose lockfile already holds the upgrade. The check reads the current version from the base branch's lockfile either way, but the code it searches should be the base's.
- Keep the plugin checkout outside the repository's directory, or the usage search reads it as part of your code.
- `--permission-mode dontAsk` denies every call the skill does not pre-approve. The pre-approved set covers the pnpm path. For npm, yarn, Python, Go, PHP, Rust, container images or GitHub Actions, add their lookups with `--allowedTools`, or those calls are denied.
- `--strict-mcp-config` and `--setting-sources user` keep the repository's own Claude Code configuration out of the run. Without them, a `.mcp.json` would start its servers on the runner (a stdio server is a command that runs there), and the permission rules in `.claude/settings.json` would widen what the run may do.
- To run on a Claude subscription instead of an API key, set `CLAUDE_CODE_OAUTH_TOKEN` to a token from `claude setup-token` in place of `ANTHROPIC_API_KEY`.
- The last three lines are the gate. The job fails unless the run finished (`status: done`), no unit is blocked, and every escalated unit's decision is `accepted`, carried or fresh; `pending`, `hold`, `switched` and `refresh` fail, since the pull request as opened is not what was approved. The compatibility verdict does not gate: your build and tests already run on the pull request.
- To make the check required before merging, add the job as a required status check on the default branch. A job that its `if:` skips reports success, so pull requests from people and other bots are not blocked. Renovate's lockfile-maintenance pull request is skipped the same way, which keeps its automerge working; it then gets no security check.
- The run reads release notes and guides it cannot trust, and the skill pre-approves commands that reach the network: `gh api` (writes included), the OSV and deps.dev `curl` calls, whose rules match any text after the URL, and `WebFetch` to any domain. A prompt injection in that text can send out whatever those commands can read:
  - `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: 1` strips `ANTHROPIC_API_KEY` and other credentials from the commands' environment and leaves the GitHub token in place, so `gh` keeps working. Keep it.
  - The GitHub token is what `gh api` can act with: grant only the permissions above, and never use `pull_request_target` with a checkout of the pull request's head. Commenting on a pull request takes `pull-requests: write`: with `pull-requests: read`, GitHub refuses the comment with a 403 even when `issues: write` is granted, and the result block's `reason` names the missing permission. With `pull-requests: write`, the token could also approve the pull request if the repository or organization setting **Allow GitHub Actions to create and approve pull requests** were on. It is off by default; keep it off, so that an injected command cannot approve the pull request.
  - Repository code is within reach of `WebFetch`. For a private repository where that matters, add a deny rule such as `--disallowedTools WebFetch`; migration guides then come from the package's repository only.
- Self-hosted Renovate posts under its own bot login; use that in the `if`.
- On a pull request Dependabot opens, the token is read-only unless `permissions` raises it, as above, and only Dependabot secrets are available: store `ANTHROPIC_API_KEY` (or `CLAUDE_CODE_OAUTH_TOKEN`) as a Dependabot secret too.

### pr-open: push the branch and open a pull request

Use it when your commits are ready for review. Add `draft` for a draft pull request, and a branch name to set the base:

```
/dev-kit:pr-open
/dev-kit:pr-open draft develop
```

It pushes the current branch and fills the repository's pull request template. It looks for the template in the repository root, `docs/`, `.github/`, a `PULL_REQUEST_TEMPLATE/` directory, or the owner's `.github` repository, and uses a short default when none exists.

- Every claim in the description comes from the diff, the commits, a linked issue, a command run in the session, or a check you report.
- The change is described in one to three plain sentences and a **Before / After** table, then **Testing:** (including what was not checked), **Reviewer notes:** when something needs a hard look, and **Go deeper:** for the specs and ADRs the branch adds or its commits name. The body fits on one screen, folds long logs into a `<details>` block, and stays valid MDX.
- A ticket field gets the key from the branch, commits or conversation, or `None`. A dependency section lists the deploy steps found in the diff (migrations, infrastructure code, env vars and secrets, permission changes, feature flags, other repositories' pull requests), or `- None`. Work the base already has, such as a squash-merged commit, is left out.
- It ticks a checkbox only when it has evidence that the item is true.
- It writes a Conventional Commits title when the base branch's history uses that style, ending with the ticket key in parentheses when the history does that too.
- It assigns the pull request to you.
- When your branch builds on another open pull request's branch, it targets that branch. When it also carries a second open pull request's commits that the target does not contain, the report and the description name that pull request and say its commits show in the diff until it merges.
- When a pull request already exists, it pushes and reports the pull request. It rewrites the description only when you ask for that, and otherwise mentions the option in one line. A rewrite edits the current description: your own sentences, bot lines, extra sections such as `## Release notes` and the tracker's link line at the end stay as they are.
- With a TypeSafe or Gemini key configured, it assesses the branch's risk, ends the description with a **Risk** section, and labels the pull request with the level, such as `risk: high`. On an existing pull request it swaps the old risk label for the new one and refreshes the description's **Risk** section, leaving the rest of the description as it is. Without a key, nothing is sent and the report says the risk was not assessed.
- When the [pr-proof](../pr-proof/README.md) plugin's skills have left proof for the branch, it adds a **Proof** section and labels the pull request `proof` while that proof matches the code. See [Proof](#proof-from-pr-proof).
- A background `code-story` run builds the branch's code story, or updates the one the description already links, and the description gets a **Code story** section with its link, on a new pull request and an existing one alike. A new story is private until you share it on claude.ai. With a TypeSafe or Gemini key, a decision model first judges whether the change is worth a story, and a typo fix, a test-only change or a small local fix gets none. See [Code story gate](#code-story-gate).
- These sections close the description in this order: **Code story**, **Proof**, **Risk**, each only when it has content, above any link reference definitions that end the body.

When the base has moved ahead, it reports how far behind the branch is and whether a merge would conflict, opens the pull request as it stands, and suggests [`merge-in-head`](#merge-in-head-merge-the-base-into-your-branch) for the sync. It never commits, merges, rebases or force-pushes, and running it counts as the per-branch push consent a repository rule may require. It stops on the default branch or a detached HEAD, and asks what to do when tracked files have uncommitted changes; untracked files stay out of the pull request and are listed in the report.

Output: the pull request URL, its base branch, the template it used, the sections and checkboxes left for you to complete, the risk level and label with the backend that set it (or why it was not assessed), the proof entries it rendered or left out, anything that failed to upload and what happened to the `proof` label, the code story link with its status (or why there is none: off, skipped by the gate with its reason, or a failure), and a one-line suggestion to run `pr-shepherd` next.

#### Proof from pr-proof

The pr-proof plugin's skills (videos, screenshots, terminal transcripts, API calls) record what they took in a manifest, `~/.cache/pr-proof/<repo>/<branch>/manifest.json`, where `<repo>` is the repository name from the `origin` remote's URL, without `.git`, and `<branch>` the current branch with `/` written as `%2F`. `pr-open` only reads that file; it needs no other part of pr-proof installed.

- No manifest means no **Proof** section. A manifest that does not parse, or has a `version` other than `1`, is ignored, and the report says so. An empty list of entries means proof was judged unnecessary: no section.
- Each entry renders in manifest order as its claim, then its proof: screenshots taken at several widths as a table with a row per screen and a column per width, a video or a single image on its own line, a terminal or API transcript as a code block, folded into `<details>` past 20 lines.
- When commits after an entry's proof changed the files it covers, the entry carries a note naming those commits. When history was rewritten since a proof was taken, one note under the heading says so.
- An entry whose media or transcript file is missing is left out and named in the report.
- The media are attached with `gh --attach`, so the description holds GitHub's `user-attachments` URLs. `pr-open` re-reads the description after the upload and reports anything that did not upload.
- More than 50 media files: the description carries the first 50 and says how many follow; the rest go in comments of at most 50 each, marked `<!-- pr-proof:overflow -->`. On an existing pull request, a run that finds a manifest first deletes the marked comments you posted earlier, even when the new manifest needs no overflow, and leaves every other comment alone.
- On an existing pull request it replaces the **Proof** section, inserts it when the description has none, or removes it when the manifest's list is empty. With no manifest, the section and its comments stay as they are.
- The section does not count toward the one-screen length budget.
- The pull request carries the `proof` label while the section shows at least one entry and none is stale or follows rewritten history; a later run that finds stale proof removes it. With no manifest on the machine the label stays as it is. The **Proof label** option turns this off, and **Proof label name** renames it.

#### Pull request artifacts

With the **Pull request artifacts** option on (`pr_artifacts`, off by default), `pr-open` uses the **Artifacts** tab GitHub added to pull requests as a public preview in December 2026:

- The full proof goes to an artifact named `Proof`. The description's **Proof** section keeps the claims, the staleness notes and a link. Past 50 media files the rest goes to `Proof 2`, `Proof 3` and so on, not to comments. A later run deletes the ones it no longer needs, and all of them when the manifest's list is empty.
- The code story goes to an artifact named `Code story`, as a page that switches chapters and languages without JavaScript. Nothing is published on claude.ai, and a claude.ai link in the description is replaced. The old claude.ai page stays until you delete it.
- A later run updates the same artifacts under the same links.

Before you turn it on:

- Install the extension. Without it, `pr-open` works as with the option off, and the report gives the install command.
- Everyone who wants to see the tab turns on **Feature preview → Pull Request Artifacts** in their own GitHub account.
- Everyone who can read the repository can read the artifacts. In a public repository the code story is public, while a claude.ai page is private until you share it.

When publishing fails, the full proof goes into the description as with the option off, and the report names the reason and the path of the local story. `/pr-proof:walkthrough-video` run on its own still adds its video to the description.

#### Code story gate

The mod's `story_signals` tool (`mcp__dev-kit__story_signals`) decides whether a branch is worth a code story. It sends the diff, its diffstat, the commit messages and the drafted title and description (without the **Code story**, **Proof** and **Risk** sections) to Jev or Gemini Decision, with what the repository is for (its GitHub description, or the opening of its README), and asks fifteen yes/no questions about the change. Nine say it is too plain for a story: cosmetic, documentation, tests only, one local fix, more of an existing pattern, mostly a removal, behaviour preserved, unrelated small edits, or configuration values. Six say a reader needs one: a new flow across files, a change to what an agent does, removing a mechanism that was doing work, text the public or customers read, a change to releases, dependency update policy or deployed infrastructure, or a defect whose cause sits outside the changed lines. The story is skipped when a skip answer clears its threshold and no story answer clears its own. `pr-open` calls it after drafting the description, so a new story starts a little later than before.

The **Code story** option sets the behaviour:

| Value | What happens |
|---|---|
| `auto` (default) | The gate decides. Without a key, with the tool failing, or for a diff too large to send, the story is written. |
| `always` | Every pull request gets a story. |
| `never` | No story. |

An existing pull request whose description already links a story always gets it updated. The **Code story gate backend** option picks the model: `auto` (default) asks Gemini Decision 2 when its key is set, and Jev 1.16 when it is not or when Gemini fails; `typesafe` or `gemini` asks only that one. Each decision, without the diff, is appended to `~/.cache/dev-kit/story-gate.jsonl`.

The questions and thresholds were calibrated on 158 pull requests the plugin author labelled and checked once on 62 more that played no part in the fit. On those 62, Gemini Decision 2 skipped 16 of the 32 the author would skip and 2 of the 30 that should have a story; Jev 1.16 skipped 11 or 12 and 2 over three runs; Gemini Decision 1 on the earlier questions skipped 21 and 4. Each model asks some questions in its own wording. That is one person's judgement on a small sample; see the [evaluation guide](evals/story-gate/README.md).

### merge-in-head: merge the base into your branch

Use it when your branch is behind its base or a pull request conflicts with it. Pass the base, a pull request number, or nothing:

```
/dev-kit:merge-in-head
/dev-kit:merge-in-head develop
```

It finds the base, fetches it, and merges it into the current branch with a merge commit. It never rebases or force-pushes. Without an argument it takes the base from, in order:

1. the open pull request for the branch (`gh pr view`);
2. `git config branch.<branch>.gh-merge-base`, the base `gh pr create` uses;
3. git alone: the reflog's `Created from <branch>` entry, the branch the current one is fewest commits ahead of, and the default branch. When these agree, it merges. When they disagree, it asks you, listing each candidate with its evidence.

The last step works in any git repository, with or without GitHub.

Conflicts are resolved by the intent behind each side: it reads the commits, pull requests and tickets behind both changes, keeps both where they fit, picks the one that serves the branch where they do not, and adds no new behaviour. It commits the merge with git's message. After every merge, clean or not, it runs the project's typecheck, tests and formatter and fixes what the merge broke, each fix in its own commit. It stops without touching anything when a rebase is in progress, HEAD is detached, or tracked files have uncommitted changes, and picks up a merge already in progress.

It asks before pushing. Set the **Push merges without asking** option (`/plugin configure dev-kit@cc-toolkit`) to push at once.

Output: the base and where it came from, each conflicted file and how it was resolved, the checks it ran, the merge commit, and whether it pushed.

## Risk assessment

dev-kit includes a mod that gives Claude the `pr_risk` tool (`mcp__dev-kit__pr_risk`). It groups the changed files of `<base>...HEAD` into slices, one per purpose of the change, and asks a decision model, [TypeSafe's Jev](https://docs.typesafe.ai/introduction) or Google's [Gemini Decision](https://aistudio.google.com/docs/decisions-api), fixed questions about each slice: the impact of a mistake, how complex the logic is, what the slice does, and which risky areas it touches. Code turns the answers into a level (`low`, `medium`, `high` or `critical`) and risk flags: security, persisted data, public contracts, CI and infrastructure, and logic without tests. `pr-open` calls it; Claude can also call it when you ask how risky a branch is. There is no slash command.

**The diff, the commit messages and the pull request and ticket descriptions passed as `context` leave your machine.** The tool exists only when a key is configured, so without one nothing is sent.

Set a key in one of two ways:

- Export `TYPESAFE_API_KEY`, or `GEMINI_DECISIONS_API_KEY` (falling back to `GEMINI_API_KEY`), in the shell you start Claude Code from (the default).
- Or enter it as the plugin's **TypeSafe API key** or **Gemini API key** option (`/plugin configure dev-kit@cc-toolkit`), which Claude Code keeps in your system's credential store. It takes precedence over the variable.

With both keys set, `pr-open` asks which backend to use, TypeSafe, Gemini or both, until you save the answer as the **Decision backend** option. With both, the **Primary backend** option (TypeSafe by default) sets the level and label, the other backend's level appears beside it in the **Risk** section, and each pair is logged to `~/.cache/dev-kit/compare.jsonl` for later comparison. The levels were calibrated on Jev. `pr_risk` asks Gemini Decision 2, with the impact and complexity questions worded for it, and Jev 1.16, with the impact question worded for it. On 630 fresh pull requests rated by two LLM judges, Gemini Decision 2 matched their level in 67.0% of cases against 60.8% for Gemini Decision 1. Jev 1.16 matched it in 69.4% and 68.9% on two runs against 65.2% and 65.6% for Jev 1.14, on pull requests already used once, so that figure is not a confirmation. The two backends were not compared with each other; keep TypeSafe as the primary backend, since the levels were calibrated on Jev. See the [evaluation guide](evals/pr-risk/README.md#gemini-decision-2-on-v9-2026-12-22).

A key set or changed during a session takes effect after `/reload-plugins`.

[The risk label](https://cct.grixu.dev/plugins/dev-kit/risk-assessment/) explains what the **Risk** section shows, [How it works](https://cct.grixu.dev/plugins/dev-kit/risk-assessment/how-it-works/) how a level is computed, [Reliability](https://cct.grixu.dev/plugins/dev-kit/risk-assessment/reliability/) what partial and low-confidence results mean, and the [Risk label reference](https://cct.grixu.dev/plugins/dev-kit/risk-assessment/reference/) every option, input and output field. The [evaluation guide](evals/pr-risk/README.md) explains how the scorer is measured.

## Permissions

Each skill pre-approves only some of the commands it runs. Anything else asks for permission unless your settings already allow it:

| Skill | Pre-approved | Still asks |
|---|---|---|
| `ci-fix` | File edits; `git status`, `fetch`, `switch`, `log`, `diff`, `show`, `add`, `commit`, `push`; `gh run view`, `list`, `rerun`; `gh pr checks`, `checkout` | `gh api` (checks from third-party apps); your test, lint and build commands |
| `pr-shepherd` | File edits; `git status`, `fetch`, `rev-list`, `pull --ff-only`, `log`, `diff`, `merge-tree`, `merge`, `worktree`, `add`, `commit`, `push`; `gh pr view`, `checks`, `comment`; `gh api graphql`; `ci-fix`; `merge-in-head` | Your test and lint commands |
| `dep-upgrade-check` | Writing files (the advisory query and the comment bodies); `printenv GITHUB_ACTIONS`; `git fetch`, `show`; `gh repo view`; `gh pr view`, `diff`, `checks`; `gh run view`; `gh api`, writes included (changelog files, commit ranges, advisories, the comments' lookup, creation and update); `gh release list`, `view`; `pnpm view`, `why`, `list`; `npm diff`; `curl -s` to api.osv.dev and api.deps.dev; WebFetch; firecrawl search and scrape; context7 | Lookups for npm, yarn, Python, Go, PHP, Rust, container images and GitHub Actions; the optional worktree build |
| `pr-open` | Nothing | Every `git` and `gh` command |
| `merge-in-head` | File edits; `git status`, `branch`, `config --get`, `reflog`, `remote`, `symbolic-ref`, `for-each-ref`, `rev-parse`, `rev-list`, `merge-base`, `fetch`, `merge`, `log`, `diff`, `show`, `blame`, `ls-files`, `add`, `commit`, `push`; `gh pr view`, `list`; `gh issue view` | Your typecheck, test and format commands |

An unattended `pr-shepherd` loop pauses at the first permission prompt. Before you start it, allow your repository's check commands in `.claude/settings.json`, for example `"Bash(pnpm test *)"`.

## Advanced

- `ci-fix` accepts the extra argument `push-authorized`. It then pushes without asking and ends with status `blocked` wherever it would otherwise ask you. `pr-shepherd` calls it this way.
- `merge-in-head` accepts the extra arguments `push-authorized` (push without asking, and end with status `blocked` wherever it would otherwise ask you) and `checkout=<dir>` (work in that worktree). `pr-shepherd` calls it this way.
- `dep-upgrade-check` accepts the extra argument `unattended`, and `GITHUB_ACTIONS=true` has the same effect. It then asks nothing, ends with status `stopped` wherever it would otherwise ask you, and posts its full report on a pull request. See [Unattended, in CI](#unattended-in-ci).
- `pr-shepherd` accepts an `iteration` argument after any pull request numbers. The loop passes it; you do not need to.
- `skills/dep-upgrade-check/bot-prs.md`, `ecosystems.md` and `security.md` are reference files the skill reads, not commands.
