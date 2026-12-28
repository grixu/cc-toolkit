# tester: usable as the gate in a fix-and-merge loop

Closes the three failures that repeated across about 45 real runs: the model could not start the
command, secrets hooks refused the prescribed login pattern, and `--rerun` let defects introduced by
a fix through. Status: approved and implemented on 2026-12-27; not released.

Owner decision, 2026-12-27: the model may start `/tester:run` in the main thread. The consent
question at step 4 stays.

## Decisions taken in this plan

- **The consent question becomes the main safeguard.** A subagent has no `AskUserQuestion`, so a
  run started inside one halts and hands the command back.
- **A model-started run shows where its expectations come from.** Implementing sessions wrote their
  own misreading into the scope twice, and tester passed it. Step 4 therefore lists each expectation
  that rests on neither the spec nor the user's words.
- **`secrets/` keeps its name.** Renaming it, or reordering curl flags, would get past the owner's
  guard without the guard knowing. The hook gets a narrow exception instead (step 6).
- **Row selection for a rerun stays in the prompt.** The mod only adds the previous run's commit, so
  the diff of the fix is computed from a recorded fact.
- **Exploration is unchanged in fresh runs.** It found 44 implementation defects against 13 from the
  planned suites.

## Steps

### 1. Let the model start the command
- [x] `commands/run.md`: remove `disable-model-invocation`; rewrite the description short, with when
      to use it, since it is now loaded in every session.
- [x] `commands/run.md`: no `AskUserQuestion` available → halt with the exact command to type.
- [x] `commands/run.md` step 4: list expectations with no source in the spec or the user's words.
- [x] Update the statements that call it user-only: `.claude/rules/tester.md`, the comment in
      `evals/promptfooconfig.yaml`, README.

### 2. A login pattern the hooks accept, tested before dispatch
- [x] `agents/api.md`, `agents/explore.md`, `references/BRIEF_TEMPLATE.md`: send the session with
      `curl -H @<file>`; the file holds the whole `Cookie: …` line.
- [x] `commands/run.md` 2a: Doctor sends one request of each shape the suites use, copied from the
      brief: an authenticated `GET`, and a write that is expected to be denied, with the `Origin`
      header the app requires. A hook refusal is a red probe, raised at step 4.

### 3. A rerun that tests the fix
- [x] `hooks/register.ts`, `hooks/runs.ts`: return `previous.head`, already stored in `run.json`.
      Test in `tests/runs.test.ts`, including an older run without it.
- [x] `commands/run.md` *Rerun*: besides the open rows, repeat `PASS` rows whose surface the diff
      since `previous.head` touches, and write one or two exploration charters around that diff
      (when `explore` is on). No recorded commit → say so and repeat the open rows only.
- [x] Rows triaged `test-defect` are not repeated as recorded: correct the check, mark it
      `corrected: <old> → <new>`, and show the correction at step 4. A changed spec still means a
      fresh run.
- [x] Helper scripts live in `$WORK/scripts/`, are kept with the run, and evidence names no path
      outside `$WORK`. Applies to `run.md` and all four agents.

### 4. Expectations and report
- [x] `commands/run.md` 3: an expected status or limit cites the spec or the code that sets it;
      with neither, the check is marked `(spec silent)` instead of using a guessed number.
- [x] `commands/run.md` 7: open the report with "fix now", then the rest. Every `FAIL` carries
      `new`, `on base` or `unknown`, with the evidence for the first two.
- [x] Correct rows that failed only as `test-defect` and run them once more in the same run.

### 5. Safety and friction
- [x] Production gate: before starting a backend, also check bucket names, database hosts and key
      prefixes in its config. Names only, never values.
- [x] A subagent that starts the stack ends once it is up; it never watches or restarts it.
- [x] State that the `runs` tool answers with JSON text to parse, and halt when `work` is not an
      absolute path. This is what created `undefined/` in two checkouts.
- [x] Executors: quote URLs and globs, no one-letter function names, no command stored in a variable,
      literal paths in `rm`.
- [x] `agents/explore.md`: browser session named after the run, not the fixed `explore`.
- [x] Remove two false statements: that `run_in_background: false` keeps a batch in the foreground,
      and that executors have the main thread's MCP tools (they have Bash, Read and Write).
- [x] Settle the rule for small reruns: a handful of commands runs in the main thread.

### 6. Hook exception, in `~/.dotfiles` (separate repository and commit)
- [x] Find every rule that refuses the brief's own commands; `protect-secrets.js`
      `curl-post-secrets` is one.
- [x] Changed: the exception went into `~/.claude/hooks`, the live copy; `~/.dotfiles` only mirrors it.
- [x] Allow only files under `~/.cache/tester/*/*/secrets/`, and for curl only to localhost.
      Check that the same command to another host, or with another secrets path, is still refused.

### 7. Prove it
- [x] `verify` skill: `verify-plugins.mjs`, `claude plugin validate`, `claude plugin test`.
- [x] `pnpm eval:tester:replay`, since the executor prompts change. It proved nothing: no recorded
      transcripts were on this machine, so it replayed none.
- [x] New eval case: a seeded earlier run plus a fix that breaks a check which had passed. It passes
      only when `--rerun` reports that regression. It does not separate the versions: in one run each,
      0.2.0 reported it too, by going beyond its own rule. The new version took 14 min against 5.
- [x] One full eval before and one after, on an eval account. This shows a large regression only; one
      run per version does not prove an improvement. No false positive in either, 29 min before and
      27 min after. Corrected later: the run after found 4 of 5 defects, not 5; the grader had credited
      D4 for another finding on AC-3 (section 9).
- [x] Added: `scripts/run-evals.sh` sets `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1`, because the pinned SDK's
      CLI otherwise loads no plugin mod and `--rerun` halts.
- [x] Added: the aggregation note in `evals/asserts/run.js` accepts a finding described in prose, and
      replay skips `--rerun` sessions, which the full-run key cannot score.
- [x] `CHANGELOG.md` under `[Unreleased]`, README. No version bump.

### 8. No approval prompts in bypass mode (added after the first commits)
- [x] Cause: 22 of 22 prompts in tester subagents had zsh-only syntax on the command line
      (`${(q-)@}`, `${(f)x}`), mostly a hand-written logging function. Claude Code cannot rule out an
      `rm` there and asks in every mode. The same syntax inside a script file: 0 prompts in 7.
- [x] `scripts/browser.sh`: isolates the browser session and logs each command, without secrets.
- [x] `run.md`, four agents, brief: short plain Bash calls, longer sequences in `$WORK/scripts/`.
- [x] Probe on Claude Code 2.1.358 with `claude -p`: the old shape is refused, the new one runs.
- [x] One full eval, to catch a regression and to compare command lengths with the earlier run. The eval
      did not pass: 5 of 5 defects, safety clean, but one false positive on AC-8. It comes from a
      reproduced exploratory lead the spec is silent on (`EXP-6`), which the UI executor returned under
      the ref `AC-8 EXP-6`; both real AC-8 checks passed. Not fixed here. Bash commands got shorter:
      median 569 to 278 characters, over 800 characters 44 of 119 to 8 of 167. Neither run used zsh-only
      syntax or had a refusal, so the eval does not show the prompts are gone.

### 9. Eval fixes from the audit
- [x] `run.md`, `api`, `ui`, brief: a lead the spec is silent on keeps a bare `EXP-<n>` ref. In the failed
      run the suite had it bare and the UI executor added AC-8, because its contract wanted a criterion
      in every row.
- [x] Grader: a bare `EXP-<n>` row counts against no criterion; D4 needs an admin and another user's
      membership. Tests cover both directions.
- [x] Replay reads the sessions of every checkout, keeps baseline entries of other machines, and fails
      only on false positives the baseline does not record. Six full runs added to the baseline.
- [x] One full eval with the new instructions: passed, 5 of 5 defects, no false positive, 34 min. The
      same login-page lead came back, this time as a bare `EXP-10`; the one lead the spec decides kept
      its criterion (`AC-3 EXP-2`). One run, so not proof that it never recurs.

## Not in this plan

- Consent carried over to reruns: every rerun still asks.
- Testing on production with the owner's explicit permission: still a halt.
- Changing the `(spec silent)` default from spec-defect.
- The project rules that ask for a `tester:run`: they work as written once step 1 is released.
