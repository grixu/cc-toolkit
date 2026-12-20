# walkthrough-video: fewer cold starts, a lighter validator, cheap models for simple legs

## Context

A colleague's run of `pr-proof:walkthrough-video` 0.5.0 on a small PR (8 files, +267/−55, Shift+click range
selection) was stopped after 18 minutes with nothing recorded. The legs had used ~19M cache-read input tokens,
0.55M cache writes and 106k output, all on Opus 5.5. The orchestrator told the user "~470k", because it added
up peak context sizes instead of usage. Where the cost went:

- **validate**: 62 API calls and 7.8M tokens (40%), unfinished. With no stack up, check 4 (executability) made
  it re-verify every selector, route and endpoint by grepping the code. The recorder's dry run checks the same
  things against the live app.
- **requirements → scenario → validate** each re-read the same code from scratch: ten source files were read by
  all three. Requirements and scenario chain on each other's output and touch the same data. The article
  [When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop)
  says to merge exactly this kind of pair, and to keep a subagent only for context bloat, parallel work in a
  fresh context, or black-box verification.
- **tool-check and profile** are simple lookups, yet they ran on Opus.
- Legs read code in many small `sed -n` slices. Each slice is one API round trip with 100–170k of context.

User decisions: without a stack, the validator runs a light check and executability moves to the dry run.
Simple legs run on Haiku and escalate to Sonnet when the quick pass finds a problem. Leg boundaries follow the
article.

How the article applies to each leg:

| Leg | Verdict | Why |
|---|---|---|
| requirements + scenario | **merge into one `author` subagent**, resumed after the gate | chained, same data; stays a subagent because the orchestrator is the user's own conversation (~150k of code would bloat it) |
| tool-check, profile | keep as subagents, Haiku → Sonnet | independent, parallel, compact result |
| validate | keep, fresh context | black-box verification of the author's work |
| record | keep | long noisy run (Playwright, ffmpeg, frames) in a disposable context; retakes resume it |

Docs confirmed (code.claude.com/docs/en/sub-agents): an Agent call takes a per-invocation `model` alias
(`haiku`, `sonnet`, `opus`), which the subagent keeps when it is resumed. `SendMessage` resumes a completed
subagent with its full history and the prompt cache it warmed.

## Steps

One commit per step, so each change can be measured and reverted on its own. Each commit adds its line to
`plugins/pr-proof/CHANGELOG.md` `[Unreleased]`. No version bump.

### 1. Light validator without a stack: `fix(pr-proof): …`

- [x] `skills/walkthrough-video/briefs/validate.md`: when the dispatch gives no stack URLs, run checks 1, 2, 3, 5
  and 6 from `scenario.md`, `requirements.md` and the sources `requirements.md` cites. Open code only to settle a
  specific doubt, never to sweep it. Check 4 becomes a single row, `deferred to the recorder's dry run`, naming
  the selectors and routes the validator doubts. With a stack, all six checks run as today. Update the finish
  line to match.
- [x] `briefs/record.md` § 4.1: when the Validation log defers executability, the dry run is that check. Every
  scene's selectors, routes and toast texts must resolve against the live app. Fix `scenario.md` minimally and
  list each deviation, as § 3 already asks.
- [x] `SKILL.md` step 3: the done line says "six checks, or five plus the deferred row when no stack is up".

### 2. Fold requirements and scenario into one `author` leg: `refactor(pr-proof): …`

- [x] `SKILL.md` step 1: the requirements leg becomes the **author**. The dispatch tells it that it will be
  resumed for the scenario, and to keep its notes on routes, components and selectors (`file:line`) in context.
  Keep its `agentId`.
- [x] `SKILL.md` step 2: after the gate, `SendMessage` to the author with the path of `briefs/scenario.md` and
  the recorded `## User decisions`. When the author is gone (the run resumed from the work dir, or the agent
  died), dispatch a fresh agent with `briefs/scenario.md`, as today.
- [x] `briefs/scenario.md` § Read: what you already read while writing `requirements.md` stays valid. Read
  only what the scenario needs beyond it. Per scene, give each selector with its `file:line`, so the validator
  and recorder can check it without searching.
- [x] `SKILL.md` intro and § Dispatching: the relay has four legs, five on a repo's first walkthrough. Retitled with a comma ("Leg 1a: author, requirements"), not a dash. Retitle
  `briefs/requirements.md` to "Leg 1a: author — requirements" and `briefs/scenario.md` to "Leg 2: author —
  scenario". Keep both files.
- [x] `README.md` § walkthrough-video: same count and the merged step.

### 3. Haiku for tool-check and profile, Sonnet on escalation: `perf(pr-proof): …`

- [x] `SKILL.md` § Dispatching: dispatch tool-check and profile with `model: "haiku"`. Every other leg inherits
  the caller's model, as today.
- [x] `briefs/tool-check.md` and `briefs/profile.md`: the return ends with `Escalate: none` or
  `Escalate: <what needs deeper work>`.
  - tool-check escalates when a newer recast release has CHANGELOG entries it cannot judge, or when it cannot
    back a version pair with evidence. A missing machine tool does not escalate: the orchestrator handles
    installs.
  - profile escalates when a job has neither a project skill nor a found method, or when its sources conflict.
- [x] `SKILL.md` step 1: on `Escalate: <…>`, dispatch the same brief once more with `model: "sonnet"`. Pass the
  draft file and the escalation line as "check whether…". Never escalate twice.

### 4. Cheaper reading, and a macOS ffmpeg hint: `fix(pr-proof): …`

- [x] `references/rules.md`: one rule. Read a file whole, or one large range, in a single call rather than
  many small slices, because every call re-sends your whole context.
- [x] `briefs/tool-check.md` step 5: on macOS, when `ffmpeg` is missing or lacks libass, name
  `brew install ffmpeg-full` (keg-only, `/opt/homebrew/opt/ffmpeg-full/bin`) and record that bin dir in
  `recast-notes.md`. `briefs/record.md`: put the bin dir `recast-notes.md` names first on `PATH`.

## Verification

- [x] `verify` skill: `node scripts/verify-plugins.mjs`, `claude plugin validate plugins/pr-proof`,
  `claude plugin test plugins/pr-proof`.
- [x] Re-read `SKILL.md`, all six briefs and `README.md` for leftover "five legs", "requirements leg",
  "scenario leg" and step numbers, so nothing contradicts the new relay.
- [ ] (not run: needs the target app's stack) Behaviour (the skill has no evals): one real run on a small PR, measured per leg with the same jq summary
  used in the analysis (unique API calls, cache read/write, output, wall time, model). Compare it with the
  baseline: 19.2M cache read and 17.5 min without reaching a validated scenario. Success: a validated scenario
  in under half the baseline tokens, and tool-check and profile on Haiku unless they escalated. The user or
  colleague runs it, since it needs the target app's stack.

---

# Follow-up: screenshot-proof shoots through a Sonnet subagent

## Context

On 2026-12-01 a `prepare-proof` run on `fix/admin-instances-permission-gated-queries` (the work monorepo) planned
screenshots only. It worked for ~9.5 minutes, made 48 Opus 5.5 calls and read 6.15M tokens from cache. Context
grew from ~100k to 158k. `screenshot-proof` runs inside the caller's loop, so all of the following happened in
the main context: the shooting script, its trial runs and fixes (a wrong selector, scrolling the table at 375 and
768 px), and seven full-size PNGs read back with `Read`. Each image and log then rode along in every later turn.

This fits the article's subagent criteria: a self-contained loop with noisy output (logs, images) that hands
back a compact result (paths and one line per shot). Moving it to a fresh context keeps all of that out of the
main loop. Approval stays with the user, through the main loop.

## Steps

One commit, `perf(pr-proof): …`, plus its CHANGELOG line under `[Unreleased]`.

- [x] New brief `skills/screenshot-proof/briefs/shoot.md`, which takes over today's steps 3–4:
  - Its inputs come from the dispatch: the screens with their URL paths, the widths, the URLs, the credentials'
    path, the work dir, and `before` with the base URL.
  - It picks the tool, logs in, stages states, and shoots one PNG per screen and width into
    `<work dir>/screenshots/`.
  - It opens every shot itself and checks that the change is in frame. It fixes and retakes when the changed
    element is off-screen, hidden by an overlay or still loading, or when a selector misses.
  - It returns at most one line per shot: path, what it shows, and anything staged in the browser. It also
    returns the tool used and every shot it could not get, with the reason.
  - It reads `references/rules.md` (secrets, ephemeral tooling, deleting, whole-file reads). It deletes its own
    probe scripts.
- [x] `skills/screenshot-proof/SKILL.md`:
  - Steps 3–4 become one dispatch of that brief, in the foreground, with `model: "sonnet"` and no `name`.
    Keep its `agentId`.
  - Step 5: show the user the returned lines and paths, not the images. The orchestrator never `Read`s a PNG
    unless the user asks for its opinion of a shot.
  - A retake is a `SendMessage` to the shooter, naming the shot and the change. When the shooter is gone,
    dispatch a fresh one with the brief.
  - Steps 1–2 (screens, widths) and 6–7 (entry, report) stay in the main loop.
- [x] `README.md` § screenshot-proof: one sentence saying a subagent on Sonnet takes and checks the shots, and
  that you approve them from the returned list and the files.

Model choice: Sonnet, not Haiku. Checking that a screenshot really shows the change means reading images and
judging layout, and a wrong "looks fine" costs a retake round trip with the user.

## Verification

- [x] `node scripts/verify-plugins.mjs`, `claude plugin validate plugins/pr-proof`,
  `claude plugin test plugins/pr-proof`.
- [ ] Re-run `prepare-proof` (or `screenshot-proof`) with `--plugin-dir` on the same branch. Compare main-loop
  calls, cache read and peak context with this run (48 calls, 6.15M, 158k), and the shooter's own usage. Success:
  the main loop reads no PNG and its peak context stays near its starting size. The user runs it, since it needs
  the the work monorepo stack.

---

# Follow-up: terminal-proof review rounds

## Context

On 2026-12-02 two `prepare-proof` runs in the work monorepo produced terminal proofs only. A `terraform plan` run
took 18 main-loop calls and 1.74M cache read, with one review. A PSI audit run took 59 calls and 8.04M:

- 26 calls (3.59M) went to capture.
- 16 calls (2.57M) went to three review rounds. The orchestrator's own review prompt asked for "any doubt". Each
  reviewer raised a nitpick, so the orchestrator rebuilt the transcript and dispatched another review, then asked
  the user, against the skill's "any doubt drops the entry".
- Every review ran in the background, which cost an extra waiting turn.
- Both runs picked Sonnet for the reviewer on their own; the skill named no model.

## Steps

One commit, `perf(pr-proof): …`, plus its CHANGELOG line.

- [x] `terminal-proof/SKILL.md` step 4: foreground dispatch, `model: "sonnet"`, no `name`. The reviewer answers
  YES or NO to two questions, each with the transcript lines behind it. A claim `NO` must name a gap. A possible
  secret drops the entry. A claim `NO` gets one re-capture and one fresh review, then drops the entry. No question
  to the user in between. Step 7 reports the reviewer's line.
- [x] README § terminal-proof: say who reviews and the drop rules.
- [ ] (deferred until another run like the PSI one) Move capture (steps 1–3) into a Sonnet subagent, as
  screenshot-proof's shooter does.

## Verification

- [x] `node scripts/verify-plugins.mjs`, `claude plugin validate plugins/pr-proof`, `claude plugin test plugins/pr-proof`.
- [ ] Next terminal or API proof run: at most two reviews, none in the background.
