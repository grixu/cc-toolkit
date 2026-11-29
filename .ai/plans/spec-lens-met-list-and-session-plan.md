# Spec lens: list met requirements, accept the session's plan

Two changes to `plugins/code-review`, taken from the comparison with Reflektor's plan check:

1. **Met list.** The `spec` lens lists every met requirement with the code line that meets it,
   so a reader can check the mapping behind `Spec: R of T requirements met`. Today only the
   count reaches the report.
2. **Session plan as a spec.** `/start-cr` offers a plan approved in this conversation, and
   plan files under the project's `plansDirectory`, as the spec. Today a plan counts only when
   it is a local file named `*-plan.md` or passed with `--spec`.

Out of scope: `cr-prepare` (headless, has no conversation; its caller passes `--spec`), fd3, the
plugin description, releasing.

## Decisions

- A met line quotes the requirement short (first ~12 words, `…` after) instead of verbatim:
  findings quote in full because the merge dedups on the quote; met lines only need to be
  recognisable.
- A requirement met by code the diff did not touch is listed with that code's ref and
  `(already there)`; one the spec defers or assigns elsewhere is not listed (it is outside `T`).
- When a met line and a finding name the same requirement, the finding wins and the merge drops
  the met line.
- The met block shows in the collapsed (clean) report too: it is the evidence behind the count.
- A plan in the conversation is used verbatim, never paraphrased: the paraphrase is what made
  Reflektor's plan check self-confirming. The text goes to a file and is passed on as `--spec`.
- Offer order stays one file: a spec (`*SPEC*.md`, `specs/`) first, then the session's plan, then
  a plan file in the diff, then an ADR.

## Steps

### 1. Met list

- [x] `references/rules/spec.md`: replace "Requirements met are one prose line" with a `MET`
  block: one line per met requirement, `- L<spec lines> — "<short quote>" → path:L<lines>`,
  `(already there)` for untouched code, then the existing `N of M requirements met` line. Add
  the short-quote rule and that a requirement with a finding is never also listed as met.
- [x] `references/scanner-contract.md` (lens 8): met requirements come back as the `MET` block plus
  the count line, still never as findings.
- [x] `references/merge-contract.md`: add a `Spec met` block to the skeleton, after `Boy-scout`
  and before `Tally`, only when a spec was given; drop a met line whose requirement also carries
  a surviving finding, and adjust `R` to match; keep the block in the collapsed report.
- [x] `commands/start-cr.md`: add `Spec met` to `<report_shape_reminder>` (line ~645).
- [x] `skills/cr-merge/SKILL.md`: check whether its returned line shape needs the block; it writes
  the report by the merge contract, so likely no change; record the outcome here.
  Outcome: no change. The report follows the merge contract; the return block lists findings
  only, and its callers (fd3) read findings, not the met list.
- [x] `README.md`: the example report and the spec lens row mention the met list.
- [x] `evals/checks/report.mjs` + `evals/promptfooconfig.yaml` eval-14: assert a `Spec met` block
  with three lines, each with a `feature-impl.ts:L<n>` ref, and none for the missing or wrong
  requirement. Update the eval-14 row in `evals/README.md`.

### 2. Session plan as a spec

- [x] Confirm in the Claude Code docs (llms.txt → settings / plan mode page) how `plansDirectory`
  works: default location, file naming, whether the path is relative to the project root.
  Record the answer here before step 2.3.
  Answer (settings-reference, `plansDirectory`): a path relative to the project root, allowed in
  any settings file; unset means `~/.claude/plans`; a path outside the project root or with a
  backslash falls back to `~/.claude/plans`. File naming is not documented; plans here get
  generated word names (`…-concurrent-starlight.md`), so no branch-name match.
- [x] `commands/start-cr.md`, "When the change carries its own spec, offer the Lens": add, after
  the spec-in-diff check and before the base and worktree lookups:
  - a plan the user approved in this conversation (plan mode, or a numbered plan they agreed to):
    when it has a file, offer that path; otherwise write its text verbatim to
    `<scratchpad>/code-review/session-plan.md` and offer that;
  - a Markdown file in the diff under the `plansDirectory` that `.claude/settings.json` names
    counts as spec-shaped.
  Update the offer order and the Tally note ("spec Lens activated from the session's plan").
- [x] `references/rules/spec.md`, "Enumerate, then map": how to enumerate a plan. A step that
  names a deliverable (a behaviour, a file, a flag, a command) is a requirement; verification
  steps ("run the tests", "verify"), checkbox ticks and progress notes are neither requirements
  nor evidence; a step marked skipped or changed with a reason counts as deferred. `scope-creep`
  against a plan clears a refactor or test the step needs to land.
- [x] `codex/skills/start-cr/SKILL.md` / `codex/host.md`: check whether Codex has an equivalent of
  an approved plan; if not, say there that the session-plan source does not apply on Codex.
  Outcome: Codex Plan mode issues a `<proposed_plan>` block (openai/codex
  `collaboration-mode-templates/templates/plan.md`), so it applies; `codex/host.md` maps it and
  rules out the `update_plan` checklist.
- [x] `README.md`: the spec discovery paragraph (lines ~98–104) names the session plan and
  `plansDirectory`.
- [x] Evals: a spec-track case with a plan file as the spec (fixture: one deliverable met, one
  missing, one skipped with a reason, one "run the tests" step) asserting one
  `missing-requirement`, nothing for the skipped and verification steps, and `1 of 2`; a
  scope-question case where the diff holds `.ai/plans/x.md` with `plansDirectory` set and the
  offer names it. Add both rows to `evals/README.md`.
  Changed: both fixtures are built by `reset-sandbox.sh` (eval-48 `plan-spec`, eval-49
  `plan-offer`) instead of R2, since they are synthetic; eval-48 also ticks the unbuilt step, so
  it checks that a tick is no evidence.

### 3. Wrap-up

- [x] `CHANGELOG.md` `[Unreleased]`: one `Changed` entry per change.
- [x] Run `/verify` (verify-plugins, `claude plugin validate`, `claude plugin test`).
  verify-plugins and validate pass; `plugin test` 17 pass, 4 fail only on the R2 eval fixtures
  pulled into `evals/cases/` (git-ignored, absent in CI).
- [x] Run eval-14 and the two new cases (about $1–3); paste the pass/fail lines into the PR.
  `run-evals.sh code-review "eval-(14|48|49) "`, one trial: 3/3 pass, $0.92
  (`.results/runs/20261128T224544Z-e6d44e4-dirty`). The in-conversation plan path is covered by
  eval-50 (approved plan written verbatim and offered) and eval-51 (rejected plan, no offer):
  3/3 each, $1.50.
- [x] Two commits, one per change: `feat(code-review): list met spec requirements with their refs`,
  `feat(code-review): offer the session's plan to the spec lens`.

## Open edge cases

- A long spec (40+ requirements) makes a 40-line met block. Accepted for now: `--spec-focus`
  narrows it. Revisit if reports get noisy.
- A plan approved in the conversation that describes a different change than the one under
  review: the offer is a question, so the user declines. No automatic matching.
- Several plans approved in one session: offer the most recent; the earlier ones are history.
