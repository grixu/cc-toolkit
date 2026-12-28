---
description: Tests the running app against a spec, a described area or the git diff, through its API, UI and failure handling, and returns a PASS/FAIL table with evidence per check. Use when the user or a project rule asks to test a change on the live app; `--rerun` re-tests after a fix. Asks for consent before changing anything.
argument-hint: "[<spec-path-or-url> | free-text scope]  (empty → scope from git diff) | --rerun [last|<run-id>]"
---

`/tester:run` verifies a running application against what it is supposed to do. It is
the light counterpart to `mt`: no persisted test plan to maintain, no staleness tracking.
One pass, one brief. The run's directory is kept outside the repo so that a later
`--rerun` can repeat its failed checks without deriving them again, and it is never a
corpus anyone maintains. You stay in the execution loop, out of the verdict loop — every
check is a concrete command whose recorded output decides pass/fail; a pass without
command proof does not exist.

`$ARGUMENTS` is the scope:
- **a spec path or URL** (e.g. `architecture/fd/<slug>/spec.md`) → derive checks from its ACs;
- **free-text** ("the org-role assignment endpoints") → derive checks from that area;
- **empty** → derive scope from `git diff` (see step 1);
- **`--rerun [last|<run-id>]`** → test a fix: repeat the open rows of an earlier run of this
  worktree (`last` when no id is given) and the passed ones the fix touches; see *Rerun*.
  A rerun takes its scope from that run, so scope text beside `--rerun` is a **block**: run
  fresh or drop the text.

Three verbs, used the same way throughout. **block** — a gate refuses; report why and where to
go next, and change nothing. **halt** — the run cannot proceed at all; say so and end the
command. **HIL** — a question to the human via `AskUserQuestion`, asked only in this main
thread. A subagent has no `AskUserQuestion`, and consent relayed by another agent is not the
user's: **halt** before discovery and answer with the exact `/tester:run …` line to start in the
main thread. A headless main thread without the tool goes on only with what the user's own message
already cleared.

A check's own outcome is never one of these: it is `PASS`, `FAIL`, `BLOCKED`, `ERROR` or `SKIP`, written in backticks wherever prose could confuse the two.

## Hard rules (non-negotiable)

- **Non-production only.** If any discovered base-URL looks like production (public host,
  prod-shaped domain, non-local + non-staging), **halt**. Verification mutates
  and injects faults; it never touches prod. A local app can still write to production through its
  config: before starting a backend, and before driving one that already runs, read the names of the
  database hosts, buckets, queues and key prefixes (`sk_live_…`) it is configured with, never the
  secret values. A production-looking one is a **halt** too.
- **Never perform an ALLOW mutation over HTTP/UI without explicit consent.** Default is a
  *read-only + expected-denial* matrix: safe `GET`s (expect 200/403) and mutation attempts
  you expect to be denied (the 403 fires before anything changes). Use a non-mutating
  probe endpoint (e.g. a `can`/dry-run route) for the ALLOW side when one exists. Real
  ALLOW mutations run only for the surface the mutation-consent gate cleared.
- **Two mutation classes, two consents.** The gate above covers feature mutations — ALLOW
  mutations of the surface under test, driven through its own API/UI. Everything that changes the
  stack *around* the feature is an environment mutation: applying a migration, editing app
  source, starting a service that wasn't running or restarting the app with different env,
  provisioning a test account, writing auth/rate-limit/config rows, seeding rows straight into the
  DB, killing a process or a DB backend. These are not covered by feature consent
  — each needs its own clearance (step 4, or an ask at the moment it becomes necessary) and an
  entry in the teardown ledger (`$WORK/TEARDOWN.md`), appended when you make the change,
  never reconstructed from memory at the end:

  ```
  | changed | how to revert | reverted? |
  ```

  Step 7 reports the ledger in full. Anything left in place on purpose (a migration kept, a
  consented injection point) is stated as a decision with its reason — a leftover the user has to
  discover for themselves is a defect of the run.
- **Artifacts in the user's data are deleted by recorded path, never by pattern.** When a check
  makes the app write into a real user-owned store — a note vault, a bucket, a mailbox — capture
  the exact name at *creation* time from the app's own record (the DB column it wrote, the API
  response, the log line) and delete precisely those. A glob or a substring sweep over a directory
  you do not own deletes the user's data; a delete count that doesn't match what you created is a
  stop-and-report, not a cleanup to push through.
- **Credentials and session tokens live in `$WORK/secrets/` and env, never in
  context.** Do not echo cookie values, tokens, or passwords into your messages or into
  any file outside `secrets/` — the rest of the run directory outlives the run.
- **A subagent's verdict is its returned table only.** The main thread triages; it does
  not re-run checks blindly.
- **No verdict on an unfired stimulus.** Asserting an effect is *absent* (no trace, no
  span, no row, no field) is valid only with proof that the producing action actually
  executed — an outbound call, a log marker, a cache write, a queue entry. Caches and async
  layers swallow triggers silently: a hit skips the producer and the "missing" effect
  becomes a false defect. No proof → `ERROR "stimulus not fired"`, never FAIL. (The
  fault-suite form — prove the fault fired — lives in FAULT_INJECTION.md; this is its
  general case.)
- **An absence read through a partial view is not an absence.** CLI/API list views with
  field groups return empty for fields they were not asked for. Before asserting a
  field/link is missing, run a positive control — the same query surface must show that
  field on a known-good object — or fetch the full object. The same trap covers runtime
  config: an env read from a sibling process (`docker exec printenv`, a fresh `node -e`)
  is not the app's effective config when the app loads it at boot (dotenv) — prove
  enablement with a live effect probe or the app's own introspection, never a parallel
  process read.

## Run directory

Open the run directory first, with the `mcp__tester__runs` tool: `scope` is `$ARGUMENTS` (or
`git diff` when empty), `repo` the absolute worktree path when the session's directory is not
the worktree under test, and `rerun` the id or `last` on a rerun. It answers with `work`, the
directory to use as `$WORK`; `previous`, the run being repeated; `explore`, whether the
exploratory suite is on; and any `warnings` to pass on. The tool keeps the newest runs of the
repository, all its worktrees together, and deletes older ones itself.

The answer is JSON text: parse it before using a field, and write `work` out as the literal path.
A `work` that does not start with `/` is a **halt**; files written under it would land in the
user's checkout.

`$WORK` holds:

| path | what | kept after the run |
|---|---|---|
| `BRIEF.md` | the environment brief (step 2) | yes |
| `SUITES.md` | every suite's checks as derived (step 3) — what a rerun repeats | yes |
| `evidence/<suite>.md` | the command and deciding output per row, written by each executor | yes |
| `evidence/<suite>.log` | every browser command with its output, written by `browser.sh` | yes |
| `scripts/` | helper scripts, stubs and generated input a check needs | yes |
| `RESULTS.md` | every suite's rows, verdicts and triage (step 7) | yes |
| `TEARDOWN.md` | the teardown ledger | yes |
| `secrets/` | cookie headers, generated passwords, browser session state | **removed at step 7** |

Put the browser script in place before anything drives the browser, your own discovery included:
`mkdir -p "$WORK/scripts" && cp "${CLAUDE_PLUGIN_ROOT}/scripts/browser.sh" "$WORK/scripts/"`. Every
`agent-browser` command of the run then goes through `bash "$WORK/scripts/browser.sh" <suite id> …`
(your own under the id `main`), which isolates the session and records the command.

Every script a check runs is written to `$WORK/scripts/`, never to a scratchpad or `/tmp`, which are
gone by the time a rerun needs them. Nothing in `$WORK` goes into the repo or a commit.

When the tool is missing or answers with an error, fall back to `WORK="$(mktemp -d "${TMPDIR:-/tmp}/tester.XXXXXX")"`, create `secrets/`
in it, tell the user this run cannot be repeated with `--rerun`, and carry on; on a rerun the
fallback is a **halt**, since there is nothing to repeat.

## Working rules

**Where verification belongs.** This command's product *is* verification, and its gates are
never softened: a check's verdict comes from a recorded command, a fault must be proven active
before any behavior is asserted, the stack's health after the fault suite is confirmed
independently of what the subagent claimed, and evidence is cross-checked against its stimulus
window. Those are gates over artifacts and over other agents' output. Re-checking your own
reasoning is a different thing and is not wanted — having derived a suite or classified a
finding, do not re-derive it to be sure.

**Scope.** A run reports; it does not repair. Diagnosing a FAIL is in scope, fixing the code is
not — no edit to application source beyond a consented Mechanism C injection point, and no
follow-up command. Make routine judgment calls yourself and ask only where two readings of the
scope would produce materially different suites.

**Talking to the human.** Say in one sentence what you are about to do before the first tool
call of a stage. While a stage runs, speak up when a gate goes red, when what you find changes
the plan, or when you need an answer — otherwise let the work run and skip the progress
narration. Step 7's report is the deliverable: lead with the outcome, then the detail.

**Bash calls stay short and plain**, yours and in every brief: one to three simple commands. A
function, a loop or a longer sequence is written with `Write` to `$WORK/scripts/` and runs as
`bash "$WORK/scripts/<name>.sh"`. Claude Code cannot check a command line its parser misreads, such
as one with zsh's `${(q)@}`, so it stops for the user's approval in every permission mode, and an
unattended run waits there. A command a hook refused is not moved into a script to get it through.

**Length of what you write to disk.** The brief carries what a subagent needs to run its suite
without re-deriving anything, and stops there; delete the template sections that do not apply.
The report covers the verdicts, the failures, the gaps and the ledger — no filler sections, no
summary that repeats the table above it.

## Flow

### 1. Resolve scope

- **Spec given** → read it. Extract the ACs (and the FR/NFR they cover), the error/edge-case
  sections, and any API/DB/config contracts. These are your *expected behavior*.
- **Free-text given** → locate the relevant code and any nearby spec/ACs; read the changed
  contracts.
- **Empty** → `git diff <base>...HEAD --stat` then read the changed files. Derive what to
  test from the diff: touched endpoints, UI flows, and error paths. `<base>` = the merge
  base with the main branch unless the user named one. Expected behavior comes from the
  code contracts (types, guards, error shapes) plus any spec/ACs the diff references.

Surfaces the scope implies:
- **API** (routes, DB effects) → `tester:api` (curl).
- **UI** (pages, flows, visibility) → `tester:ui` (agent-browser).
- **Error handling** that requires *causing* a failure (dependency down, 5xx, timeout,
  malformed response, fail-closed) → `tester:fault`.
- **Pipeline effects** (trigger → wait → verify a downstream export/consumer/spawned job)
  → one stateful subagent owning the whole chain (see step 5).

### 2. Runtime discovery → build the brief

Discover the live stack fresh (this is what rots in stored config, so never assume it):
- **Ports / services** — `docker ps` and/or the project's process list; identify frontend,
  backend, DB, and any swappable dependency.
- **Real routes** — from an OpenAPI/router artifact if present, or the code. Confirm the
  base path and any envelope (e.g. `{success,data}`), and correct any assumed route
  (`/me` vs `/user`, `/api/v1` prefix or not) against reality.
- **Personas + roles** — the test accounts and their roles/permissions, from the DB or a
  seed. Record user ids and expected roles.
- **Auth** — establish each persona's session once (log in via `agent-browser`, export the
  session cookie for curl; or a token/hook per the app). Store cookie headers as one-line
  files in `$WORK/secrets/`, and a password the browser will type there too: the browser log
  masks only values it finds in that folder.
- **Pre-state snapshot** — before the first mutation of any kind, record the baseline the run
  will have to restore *to*: row counts per status, singleton/state rows, which processes and
  ports are up, and what already exists in any user-owned store the app writes to. This is what
  "restored" gets measured against at step 7. Without it you are restoring to an *assumption* of
  what pristine looks like — and a state row the app creates during the run reads as pre-existing
  or as litter with equal plausibility. A snapshot that copies rows holding passwords, password
  hashes, tokens or keys goes into `$WORK/secrets/`, since the run directory outlives the run;
  the brief quotes only counts and ids from it.
- **Dependencies for fault-injection** — the container/process name, how the app reaches
  it (so a suite can pause/stop it or front it with a proxy), and how the stack is
  supervised: read the launcher (compose flags, restart policy) to learn what a single
  container's exit does — under `docker compose up --abort-on-container-exit`, restarting
  one service tears the whole stack down.

**If discovery finds the stack down** — no processes, a missing `.env`, a stopped Docker daemon —
bringing it up is a first-class path, not an automatic block. Starting the servers, provisioning a
test persona (generate its password into `$WORK/secrets/`, never print it, never a real user), and seeding
any DB fixture a state needs (e.g. a `COMPLETED` row so the 409/duplicate path is drivable) are
**environment mutations**: clear them through step 4 (or ask the moment one becomes necessary),
ledger each as you make it, and start only what discovery proved absent. A subagent asked to start
the stack returns as soon as it is up and has no watching or restarting in its brief: one left
watching reads the run's own restarts and teardown as crashes and brings the stack back. Consent
declined → the affected suites are `blocked` with the concrete lack, never a false FAIL.

Write it all into a single `$WORK/BRIEF.md` using
`${CLAUDE_PLUGIN_ROOT}/references/BRIEF_TEMPLATE.md` as the skeleton. The brief is the
shared contract every subagent reads — it must be self-sufficient (base-URL + quirks,
personas + cookie files, topology, curl pattern, DB pattern, dependency/fault surface, the
**expected-behavior / enforcement model**, safety rules, and the strict return format).

If a piece cannot be discovered (no DB access, a persona won't log in, a route can't be
confirmed), record the concrete lack in the brief — the affected checks become `blocked`,
never guessed and never a false FAIL.

#### 2a. Doctor — is this instance worth driving?

Before deriving suites against the stack, prove it answers the way the brief says it does.
Doctor runs in the main thread, a handful of commands, and is read-only until consent is given:

- **API** — one `GET` per base URL on a route outside the scope under test, asserting the status
  and envelope the brief recorded. One call proves the port, the prefix and the envelope.
- **Sessions** — per persona, the current-user endpoint with that persona's cookie file returns
  its id. A session that does not restore is that persona's problem, not the stack's.
- **UI** — when a UI suite is planned, `agent-browser` opens each route those suites start from
  and asserts one landmark with `--json`. This also warms the routes: a dev server that compiles
  a route on its first visit answers slowly once, and a suite meeting that first visit reads it
  as a broken page.
- **Request shapes** — one request of each shape the suites will send, copied from the brief's
  patterns character for character: an authenticated `GET` now, and, only in the pass right before
  dispatch, a write that must be denied, with the headers the app demands of its own client
  (`Origin`, CSRF). The write waits for step 4 because an app with broken authorization performs it. This
  catches what a plain `GET` cannot: a local hook that refuses the command, a missing header, a
  host the app does not serve. A refused command is a red probe about this machine; report the
  refusal and ask, at step 4 or right then, and never reword the command to get past the hook.
- **Fault dependencies** — when a fault suite is planned, each dependency it will perturb is
  running and reachable through the app, so a later "dependency down" observation has a known-up
  baseline.

Pick landmarks the scope does not touch. A Doctor probe on the feature under test turns a
feature defect into an environment failure, and the defect leaves the report as `BLOCKED`.

Record each probe in the brief's Doctor table with its command, result and generation. A red
probe is a fact about the environment, never a verdict on the scope: it becomes an unlock
question at step 4 (start, restart, re-login) or, once declined, `BLOCKED "doctor: <probe>"` on
exactly the suites that rest on it. A suite is never dispatched into a stack already known to be
down.

Doctor runs again right before dispatch at step 5 and after every restart of the app under test.
The question round and any environment mutation sit between discovery and dispatch, and the stack
can change under both.

### 3. Derive suites

Project the ACs (or the diff) into suites — one suite per coherent area (a resource, a
flow, an error class), each a small list of checks. A check is
`| AC/ref | check | expected | actual | PASS/FAIL |`, whose first cell names the criterion and
the check id together (`AC-4 S4-2`). Positive per observable behavior;
negatives only for error paths the scope actually enumerates.

An expected status, limit, count or threshold comes from a source you can name: the spec's line, or
the code that sets it (this app's validation errors may answer 422, not 400). With neither, mark the
check `(spec silent)` and expect only what is plainly reasonable, such as "a 4xx"; a guessed number
turns into a false `FAIL`.

#### 3a. Widen from the spec — scan the code's behavior, not just its routes

The AC list and the route map under-cover on their own: they miss behavior that is
authz/logic-dependent but has no dedicated route or AC of its own. Before finalizing suites,
read the code around the changed surface and expand:

- **State transitions & behavioral branches, not just routes.** A guarded behavior often
  hangs off a *generic* endpoint — accepting an invitation is a `status: pending → active`
  transition on `PATCH member/:id` that then grants a role, not a route named `accept`. For
  each changed resource/permission, trace the service methods that branch on it or on a status
  enum and produce a side-effect (`search_graph`/`trace_path`, or read the service). Each such
  branch is a candidate check even when no route or AC names it.
- **Transitive consumers of the changed surface.** The diff may change a *mechanism* (an authz
  policy, a resolver, a derived role) whose own code its callers don't touch — yet their
  behavior rides on it. Expand from "what changed" to "what consumes what changed": who reads
  the changed attribute, who is gated by the changed derived role, who calls the changed guard.
  Those consumers are in scope even when their files are untouched.
- **Causal chains as one scenario.** A permission model exists so that one action changes what
  a principal may do next — accept an invite → a role is assigned → a formerly-403 read now
  returns 200. Model the chain as a single ordered suite and assert the *consequence*, not just
  the action's 2xx (the BRIEF's expected-behavior model carries the oracle for this).
- **Permission matrix × derived-roles as a checklist.** Enumerate every
  `(resource, action, derived-role)` cell the changed policy defines and cross it off against
  what a check actually drives. One derived role (`self`) gates *several* actions — delete own
  membership and accept/reject own invitation — cover each, not only the first you hit.

#### 3b. A gap needs a code-level reason

A behavior is an uncovered gap only when it needs infrastructure or human judgment (perf
thresholds, UX quality, multi-pod convergence, live time-window events), or when a code search
confirms there is no route or state transition to drive it. "No endpoint for X" must be
*verified in the code*, never assumed — a behavior reachable through a non-obvious route or a
status transition is not uncoverable, and writing it off as such is a false negative worse
than a FAIL. Do not invent a check for a genuine gap; list it with its concrete, code-cited
reason.

A gap is only final once step 4's capability question has been asked and declined. A missing
CLI, an absent injection point, a service that isn't up are *this environment's* limits, not the
behavior's — and they are usually one user action away from gone.

Show the derived suites (count + one line each) and the surface each needs, plus an
explicit `fault surface:` line naming the mechanism each fault check will use (A pause/stop,
B base-URL swap, C introduce the injection point), or `none` with a code-cited reason that
accounts for all three — a `none` that only rules out A and B is the failure mode this line
exists to catch. Same bar as 3b. The step-6 skip gate can only fire on a check that exists: a
fault surface never stated is how fail-open/fail-closed behavior escapes verification silently.

#### 3c. Exploration charters

When the run directory answered `explore: true`, also write charters for one `tester:explore`
suite (id `X`). The derived suites cover what the scope says should happen; exploration looks for
what nobody wrote down — input the spec never names, sequences it never orders, states it never
reaches. A charter is one line, `id | surface | posture | charter`:

- **surface** — `api` or `ui`;
- **posture** — `fuzzer` (malformed, empty, oversized, duplicated, wrong-type input),
  `skeptic` (the claims the scope makes, tested from the side: back button, double submit, a
  stale session, a direct URL to a step) or `newcomer` (the flow as a first-time user walks it);
- **charter** — one sentence naming the area and what to try, e.g. `the cart line endpoint —
  zero, negative and huge quantities, a missing product id`.

Write one or two charters per area of the scope, six at most, each aimed at the scope rather than
at the app at large. With `explore: false`, write none and say so in one line.

#### 3d. Freeze the suites

Write every suite to `$WORK/SUITES.md`: per suite its id, surface, executor and a check table
`| ref | check | steps | expected | source |`, then the charters. `source` is the spec line, the
`file:line`, the user's words, or `spec silent`. It is what a later rerun repeats, so a
check reads on its own: the route or page, the persona, the input and the expected outcome, with
no "as above".

### 4. Confirm scope + mutation consent (HIL)

Ask once with `AskUserQuestion` (group choices into at most 4 options per question — the
tool rejects more):
- **which suites** to run (or all), the exploratory suite listed among them;
- **unsourced expectations** — state in the question every expectation whose source is neither the
  spec nor the user's own words, code-derived ones summed up in one line. When you started this run
  yourself, or wrote its scope, name your own reading of the request as such: a run that checks the
  implementer's misreading passes it;
- **mutation consent** — `all` / `selected` / `none` (default `none`): whether real ALLOW
  mutations may be performed, and for which endpoints. Under `none`, the matrix runs
  read-only + expected-denial as above. Cover both classes: alongside the feature mutations,
  list the environment mutations the suites will need (a pending migration, seeding rows, a
  restart under changed env, a source-level injection point) — each one the user clears goes
  into the teardown ledger the moment it happens.
- **missing capabilities** — the one question that decides how much of the scope is reachable at
  all. For every check heading for `blocked` or an uncovered gap, name the single concrete thing
  the user could do to unlock it, and ask. Typical unlocks: start a service or put a CLI the app
  shells out to on `PATH`; clear a Mechanism C injection point (step 6) for a dependency with no
  base-URL env; bring up a container; hand over a credential; supply a disposable email for a
  brand-new-user flow (invite/sign-up with an address not yet in the system) — never fabricate that
  one, the path may send real mail and registers the account in a possibly-shared IdP.

  A blocker the user can clear in one action is a question, not a verdict. Ask before the
  report, not after it: capabilities the user could have granted in a sentence are the difference
  between a run that verifies the feature and one that reports it unverifiable. Unlocks declined
  (or genuinely outside the user's reach — perf thresholds, human judgment, multi-pod convergence)
  become `blocked` checks and gaps *then*.

### 5. Execute — fan out, one subagent per suite

Re-run Doctor (2a) first and dispatch only the suites whose probes are green.

Dispatch the API and UI suites in parallel, each in its own subagent
(`tester:api` / `tester:ui`), every one pointed at `$WORK/BRIEF.md`. Each returns only
its results table plus up to 5 notes — no curl bodies, no logs, no context flooding — and
writes `$WORK/evidence/<suite id>.md` with the command and deciding output behind each row.
The assertion contract holds: every row backed by a concrete command whose output is recorded;
`blocked` (precondition unavailable, e.g. cookie expired) and `error` (harness broke) are
distinct from `FAIL`.

**Exploratory suite, then its reproduction.** Once the API and UI suites have reported,
dispatch `tester:explore` alone with the brief and the charters: it may drive the same records
those suites assert on, so it never runs beside them. It returns leads, not verdicts — what it
tried, what happened, and why that looks wrong. A lead is a claim from a model, so none reaches
the report as a finding until a deterministic check reproduces it:

1. Turn each lead into a check with ref `EXP-<n>`: the exact request or browser steps the lead
   describes, and the outcome the lead says is wrong stated as the expected behaviour's
   opposite. Where the scope decides the right behaviour, cite it and name the criterion in the
   ref (`AC-4 EXP-2`). Where it is silent, write the expectation as a reasonable one, mark it
   `(spec silent)` and leave the ref bare: a criterion there would report as broken something the
   spec never promised.
2. Dispatch those checks as one more suite (`R`, appended to `SUITES.md`) to `tester:api` or
   `tester:ui` by surface — the same executors, the same contract.
3. A `FAIL` row there is a reproduced finding and is triaged at step 7 like any other. A lead
   whose check passes, or that could not be turned into a check, is an `observation` marked
   "not reproduced", with the lead's own words.

Mutation consent covers exploration like any suite: under `none` it explores read-only and
with expected-denial attempts, and an environment mutation it would need is asked for, not
taken.

Dispatch the batch in one message and give no subagent a
`name`: an unnamed subagent hands you its final message, while a named one answers only a
`SendMessage` pull and can leave you holding no deliverable at all.

**Collecting the tables.** A subagent's deliverable is its final message — the return contract
every executor states, "your final message is only the table". It reaches you one of two ways,
and both are complete:

- inside the `<result>` block of its completion notification, the usual case in an interactive
  session, whatever `run_in_background` says;
- as the tool result, when the call ran in the foreground.

A completion notification carrying a `<result>` block *is* that suite's table: read it and
aggregate. Do not wait for a second delivery, do not schedule a wakeup or poll a suite that has
already reported, and give a background fan-out no per-notification turn — aggregate once, after
the last completion arrives. A suite whose table you already hold is done; continuing to wait
for it is how a run ends with every check executed and nothing reported.

Fan out by default; running a suite yourself is the exception, and needs one of exactly
three reasons: the whole run is a handful of commands, as a small rerun often is; it is a stateful
chain that must be owned end-to-end (the pipeline and fault cases below); or it needs a capability
the executors lack. They have `Bash`, `Read` and `Write` and no MCP tools, so a query that only an
MCP tool can run is yours: run those rows here and leave the rest of the suite to its executor.
Quietly absorbing every suite into the main thread is how an hour of evidence ends up in one context, which is the failure the fan-out exists to prevent.
Delegation has a ceiling too: one subagent per suite and no more, never a subagent to re-check
another subagent's table.

The brief is the contract the subagents read. If the criteria above genuinely put everything in
the main thread, keep it short — a discovery record you cite in the report, not a full contract
written for nobody.

A suite that is a pipeline — trigger → wait (minutes) → verify the downstream effect
(an export landing in an observability backend, a queue consumer, a spawned job) — is
stateful and long-running: dispatch it as one subagent that owns the whole chain
(trigger, wait, verification), with the waiting in background polls. Never split the chain
into parallel fragments, and never let its waiting sit in the main context — long stateful
verification inline is how a run ends up compacting mid-flight.

**Every restart of the app under test opens a new environment generation.** Label them
(`gen-1`, `gen-2`, …) with what changed — env vars, a source edit, a config row — and keep each
generation's logs in its own file. Evidence does not cross the boundary: a log-line baseline,
a stub's hit count, an established session, a row written under the previous config all belong to
the generation that produced them. Fault suites restart the app by design (Mechanisms B and C), so
this is the common case, not an edge one; every evidence row cites its generation alongside the
stimulus window.

A background monitor is part of the evidence chain: its cap must exceed the watched
process's expected duration (from the brief's expensive-triggers row), it heartbeats each
poll to its log, and its final line states the outcome explicitly — `DONE <state>` vs
`TIMEOUT after <n>s`. A cap-exit that reads like completion sends the orchestrator chasing
phantom results; an empty log must mean a dead monitor, not a quiet one.

Before firing an expensive trigger (minutes of wall-clock, real tokens, real side
effects like a PR or an email), re-verify its preconditions from the brief at fire time,
not discovery time: restart-volatile state (a container-local binary, a warmed cache, a
linked integration) can vanish between the two — and a known gotcha from memory or a prior
run that kills the trigger is a wasted run, not a finding. At the same moment, establish
its expected duration from history (a previous run's rows or logs) into the brief's
expensive-triggers table: it sizes the monitors and wakeups, and it is the fact to cite
when the user proposes intervening in a run that only *looks* stuck — resetting a healthy
30-minute run at minute 24 pays for the same run twice.

After any consented mutation, compare the actual blast radius against what was cleared:
fan-out triggers (a retrigger that re-runs a whole pipeline, a job that spawns children)
can exceed the consented surface by orders of magnitude — read the trigger's implementation
*before* firing to know its fan-out. Exceeded anyway → report the delta immediately and
hold further mutations of that class until re-consented.

### 6. Fault-injection suite — solo, last

Run any `tester:fault` suite alone, after every other suite, the exploratory one and its
reproduction included, has reported — it perturbs the
shared stack, and pausing a dependency or fronting it with a proxy would corrupt parallel
suites. It picks the mechanism per fault kind from
`${CLAUDE_PLUGIN_ROOT}/references/FAULT_INJECTION.md`. **Teardown is mandatory** — the
dependency restored and any proxy removed even if a check errors. After it returns,
confirm the stack is healthy again yourself rather than on the subagent's word.

Before skipping a fault check, read that reference's *Scope / when to skip* and walk its three
rungs in order. Each rung you step down past is a claim needing evidence, never an assumption,
and the reference carries what each one requires. Two things decide the outcome: a base-URL env
that exists is swappable whatever it currently points at, and an app that constructs the
dependency's client itself can have an injection point added (Mechanism C, cleared through
step 4). "No `*_BASE_URL`" is therefore the trigger for C, not a skip.

A skip reason names what was checked (`no base-URL env and no in-code client — checked <file>`),
never an assumed "probably can't". Same bar as a derivation gap (3b).

### 7. Triage + report

For each genuine `FAIL` (never `blocked`/`error`), read the check and its evidence and
classify:
- **impl-defect** — faithful check, behavior ≠ expected → code bug;
- **test-defect** — the check mis-projected the scope (wrong route/expected/stale
  assumption) → fix the check, not the code;
- **spec-defect** — faithful check, defensible impl, the conflict is rooted in an
  ambiguous/contradictory spec.

**Default under uncertainty = impl-defect**; the other two need concrete evidence. A reproduced
`EXP-<n>` row whose check was marked `(spec silent)` is the exception: the scope never said what
should happen, so it defaults to **spec-defect** — a question for whoever owns the spec — unless
it breaks a rule the scope states elsewhere (its error-envelope or status table, a security
property), which makes it an impl-defect.

Say for every `FAIL` whether the change under test caused it: `new`, `on base` or `unknown`. The
first two need evidence — the same check on the base build when one is at hand, or the diff showing
that the deciding code did or did not change. `on base` rows stay findings; they are only not
regressions.

A `test-defect` is corrected and run once more in this run, by the same executor type, so the report
ends on the behaviour and not on the bad check. Keep both rows: the corrected check gets the suffix
`b` and `corrected: <old> → <new>` in its check cell, and the original keeps `FAIL` with triage
`test-defect`.

Before triaging a subagent's finding, cross-check its cited evidence against the suite's
own stimulus window and its environment generation: a trace/row id or timestamp that
predates the suite's trigger (an earlier probe, a previous run), or a baseline taken before a
restart that changed the app's config, invalidates the row — re-verify directly, scoped to the
window and the current generation, before classifying.

A root cause is a hypothesis, not a finding. Reading the code and locating a plausible
mechanism makes it at most PLAUSIBLE; call it CONFIRMED only after a discriminating
experiment — a minimal repro, an isolation harness, a second telemetry source — whose
outcome the hypothesis predicts. Report the FAIL (the fact) separately from the root cause
(the hypothesis + its confidence); a confident wrong root cause poisons the fix downstream.

An anomaly noticed while diagnosing something else — a counter reading higher than the retry
budget allows, a loop that ran twice, a state that shouldn't exist — gets its own row classified
`observation`, with its evidence and an explicit "not investigated". A confirmed mechanism
explains what it was tested against, not everything sitting next to it; folding the odd number
into the neighbouring defect's narrative is how a second defect leaves the run undiscovered.

Write `$WORK/RESULTS.md` — every executed row as `| suite | AC/ref | check | expected | actual |
verdict | triage | since |`, one row per check with the values written out, never "see SUITES.md" or
"as expected"; `since` is `new`, `on base`, `unknown` or empty — then the observations, gaps
and ledger — and then remove `$WORK/secrets/`
with `rm -rf --` and its absolute path typed out literally; a variable in an `rm` path stops for
a permission prompt. A run without `RESULTS.md` is one a rerun cannot pick, and the next run's
tool call removes any `secrets/` a crashed run left behind.

Report: open with "Fix now" — the defects worth fixing before this change ships, worst first, one
line each with its criterion, its effect on a user and its `since`; or one line saying there are
none. Lost or corrupted data, money, access and security go there whatever their triage. Then a
consolidated table per suite (pass/fail/blocked/skipped counts), every FAIL bound
to its AC/ref with the verdict and actual-vs-expected (a defect grouping rows names each
criterion it breaks, not only the check ids, because the spec's owner reads by criterion), the
reproduced exploratory findings, the
`observation` rows (unreproduced leads among them), the uncovered gaps, the teardown ledger in
full (what was changed, what was reverted, what deliberately stays and why) with restoration
verified against the step-2 snapshot and quoted, and one line of suggested next action. Close
with the run directory and, when any row is `FAIL`, `BLOCKED` or `ERROR`, the line that repeats
them after a fix: `/tester:run --rerun <run id>`. Then stop — never auto-run a follow-up, and
commit nothing.

## Rerun

`--rerun` tests a fix. It repeats the earlier run's open rows with the checks that run recorded, so
the before and after compare the same checks instead of two derivations, and then looks at what the
fix itself may have broken.

- **Read** the previous run's `run.json`, `BRIEF.md`, `SUITES.md`, `RESULTS.md` and `evidence/` from
  the `previous.path` the tool returned. Skip steps 1 and 3 apart from what this section adds.
- **Pick the rows**, and copy their `SUITES.md` entries into this run's `$WORK/SUITES.md`, so this
  run can itself be repeated after the next fix:
  1. **open** — every `FAIL`, `BLOCKED` and `ERROR` row, except a `test-defect` row whose corrected
     `b` row passed;
  2. **touched** — every `PASS` row whose route, page, component or shared code the fix changed. The
     fix is `git diff <previous.head>` in the worktree plus its untracked files; it can hold more
     than the fix (work uncommitted at that run, a merged main), and rows are picked from all of it.
     Read the diff for shared code: a changed helper touches every row that goes through it.

  When the previous run was itself a rerun, its `RESULTS.md` holds only the rows it executed. Follow
  `rerunOf` in each `run.json` back to the first run, take every row's latest verdict, and compare a
  row against the `head` of the run that gave it. A run missing from that chain was pruned: say
  which rows could not be considered.

  With `previous.head` null or unknown to git, there is no diff: repeat the open rows only and say
  in the report that the fix was not checked for regressions.
- **Correct a check that is known to be wrong** instead of repeating it. A `test-defect` row without
  a passing `b` row gets its check corrected, marked `corrected: <old> → <new>`, with the source of
  the new expectation. Never correct a check because the fix behaves differently: that is the
  `FAIL` this run exists to show. A spec that changed since the previous run makes this a **block**:
  run fresh.
- **Explore the fix.** When the run directory answered `explore: true` and the diff is not empty,
  write one or two charters around the changed behaviour: the neighbouring input, state and screen
  size its new condition turns on. They run and reproduce as in step 5.
- **Step 2 runs in full.** Sessions, the pre-state snapshot and the stack itself belong to now,
  not to the previous run, and its `secrets/` is gone. Write a new brief: the previous one's
  oracle and topology, with every discovered fact re-confirmed. Doctor runs as usual.
- **Step 4 asks again.** Consent never carries over between runs; list the rows to repeat, grouped
  as open, touched and corrected, and the charters.
- **Step 5 repeats rows, not suites.** Each executor gets its suite's rows to repeat with the
  recorded command from the previous `evidence/<suite>.md`, and runs that command with only
  `$WORK` and session paths changed; copy the scripts those commands use from the previous
  `scripts/` first. Runs made before 0.3.0 recorded two forms to translate, not repeat:
  `-H "Cookie: $(cat <file>)"` becomes `-H "@<file>"`, since the file now holds the whole header, and
  a bare `agent-browser …` goes through `browser.sh`. A row with no recorded command, such as one `BLOCKED` before its suite was
  dispatched, runs from its `SUITES.md` steps. A check whose route, page or selector no longer
  exists is `ERROR "check stale — run fresh"`, never a `FAIL`. Reproduced findings of the previous
  exploration are rows of suite `R` and repeat like any other; new ones continue the `EXP-<n>`
  numbering. Fault rows still run solo and last.
- **Step 7 reports the change.** The report's table is `| suite | AC/ref | check | before | now |`,
  grouped as fixed (now `PASS`), still failing, broken by the fix (was `PASS`, now `FAIL`),
  new from exploration, and changed (any other move). Say how many passed rows were not repeated
  because the diff does not touch them. `RESULTS.md` keeps the step-7 row format with the current
  verdict, for the rows this run executed only, plus the run id it repeated, so a later `--rerun`
  reads it like a fresh run's.

## Gate table

| Gate | Where | Type |
|---|---|---|
| Production-looking base-URL, or a production-looking database, bucket, queue or key prefix in the app's config | step 2, before starting or driving a backend | halt |
| No `AskUserQuestion` (subagent) | start | halt — hand back the `/tester:run …` line; a headless main thread uses only consent in the user's own message |
| `work` from the `runs` tool is not an absolute path | start | halt — parse the JSON text |
| `mcp__tester__runs` missing or erroring | start | fresh run: temporary work dir, say `--rerun` is unavailable; rerun: halt |
| `--rerun` with scope text beside it, no finished run to repeat, or a spec changed since that run | start | block — run fresh, or name a run id |
| Exploratory lead | step 5 | never a finding by itself — reproduced by an `EXP-<n>` check (`FAIL`) or reported as an `observation`, "not reproduced" |
| Recorded check known to be wrong (`test-defect`) (rerun) | *Rerun* | corrected and marked `corrected: <old> → <new>`, never repeated as recorded, never corrected to match the fix |
| Recorded check whose route, page or selector is gone (rerun) | step 5 | `ERROR "check stale — run fresh"`, never `FAIL` |
| Scope unresolvable (no spec, empty diff, no code) | step 1 | block — ask the user to name a scope |
| No live stack reachable | step 2 | bring it up under consent (env mutation: start servers, provision persona, seed fixtures → ledger); block only what consent declines |
| Doctor probe red (API, session, UI landmark, request shape, fault dependency) | step 2a, again before dispatch and after every restart | HIL — the unlock that turns it green; declined → `BLOCKED "doctor: <probe>"` on the suites resting on it, never a dispatch into a known-down stack |
| Suite dispatch | step 5 | one message, no `name` on any subagent |
| A suite's table has arrived | step 5 | a completion notification's `<result>` block is the table — aggregate it; never wait, poll, or schedule a wakeup for a suite that already reported |
| Persona login fails | step 2 | that persona's checks `blocked` (no cascade) |
| Mutation consent | step 4 | HIL (all / selected / none) |
| Check heading for `blocked` / a gap that a user action could unlock | step 4 | HIL — name the one concrete unlock (CLI on `PATH`, Mechanism C, a container, a credential) and ask; only a declined or out-of-reach unlock becomes a gap |
| New-user (invite/sign-up) scenario in scope | step 4 | HIL — ask for a disposable email; none given → those checks `blocked` |
| Fault dependency not swappable / not pausable | step 6 | walk the three rungs: env exists → Mechanism B (a stage/HTTPS value is still swappable); no env but an in-code client → Mechanism C (consented, additive); neither → skip with the checked reason, never assumed |
| Negative check ("X is absent") without proof the producer ran | step 5/6 | `ERROR "stimulus not fired"`, never FAIL — prove it via log marker / cache write / outbound call |
| Finding evidence outside the suite's stimulus window | step 5/7 | invalid row — re-verify directly, scoped to the window |
| Evidence carried across an app restart (baseline, hit count, session from an earlier generation) | step 5/6/7 | invalid — re-establish the baseline in the current generation before asserting |
| Mutation blast radius exceeds consent | step 5/6 | report the delta, hold that mutation class pending re-consent |
| Environment mutation not yet cleared (migration, source edit, restart under changed env, auth/config row, killing a process/backend) | any step | HIL — ask at that moment; once cleared, append to the teardown ledger before proceeding |
| Cookie expired mid-run | step 5/6 | `blocked` "cookie expired", never a FAIL |

## Not in scope of this command (use `mt` instead)

A persisted, versioned test corpus that reconciles with spec drift (hashed `deps`,
staleness, lock files, a DoR-gated plan) is `mt`'s job. `tester` is the "verify it now"
pass. Its kept runs are a record for `--rerun`, outside the repo and pruned by age; nothing
reconciles them with the spec, and a rerun after the scope changed is a fresh run.
