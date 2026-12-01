# omp as a second external review in code-review and fd3

## Context

collegium 0.2.0 runs tasks through omp (MiniMax M3.1-Flash, GLM-5.4, GPT-6.2), but its two callers
still reach only Codex:

- **code-review** has one external review, hardwired to Codex: entry `codex` in `lenses.active`, scanner
  `cr-scan --lens codex`, file `codex.md`, setting `collegium_run`, contract
  `references/codex-review.md` (`harness: codex`).
- **fd3** never calls Collegium itself. `implement-run.js` takes `codexReview` and passes
  `cr-prepare --codex`; it runs one scanner for the `codex` entry. The `implement-tasks` skill never
  asks for it or passes it, so fd3's Codex review is unreachable today.

The owner chose **two independent external reviews side by side**: `omp` beside `codex`, each with
its own always/never/ask setting, entry, scanner and file. A finding both report, or one that lands
on a Claude lens's code, counts as independent convergence.

**Blocker found in exploration:** omp's read-only mode has only `read`, `grep` and `glob`, no shell,
so it cannot run the contract's `git -C <checkout> diff …`. The scanner writes the diff to a file
first, and the task text tells the agent to read it. Codex gets the same file, so the task text stays
one text (a change to Codex's prompt, unevaluated).

## Steps

- [x] 0. Copy this plan to `.ai/plans/omp-external-review.md`; `git restore` the file plan mode used.

### code-review

- [x] 1. **Contract.** `git mv references/codex-review.md references/external-review.md` and generalise
  it over a table of the two reviews:

  | id | harness | setting | sends the change to |
  |---|---|---|---|
  | `codex` | `codex` | `collegium_run` | OpenAI |
  | `omp` | `omp` | `omp_run` | the providers mapped for omp in the Collegium config (MiniMax, Z.ai, OpenAI…) |

  Every `codex` in **When it runs**, **The run** and **Rendering** becomes `<id>`: file `<id>.md`, skip
  header `Lens: <id> · skipped: <reason>`, Tally `skipped: <id> — <reason>`. The question names the
  provider from the table. **The run** gains step 1b: write
  `git -C <checkout> diff <diff_args> -- <entry files>` to `<context>/<id>.diff` (empty file when
  `diff_args` is `null`); the task text's `View each file's change` line becomes `Read the change in
  <context>/<id>.diff`. Schema, timeout and rendering rules stay as they are. Add one line: omp
  without palettes in the Collegium config answers with an error string, which is the skip reason.
- [x] 2. **Setting.** `.claude-plugin/plugin.json` userConfig `omp_run` beside `collegium_run`, same
  `always|never|ask`, default `ask`; title `omp review through Collegium`, description naming that
  it sends the change to the providers mapped for omp. `collegium_run` keeps its key.
- [x] 3. **`/start-cr` Step 2b–3** (`commands/start-cr.md`): decide each external review by the
  contract, both from one `ToolSearch`; with both on `ask`, one `AskUserQuestion` call holding two
  questions. One scanner call per external entry in the Step 3 message; the "never call
  `collegium_result` for the notice" rule covers both.
- [x] 4. **`cr-prepare`** (`skills/cr-prepare/SKILL.md`): `--omp` beside `--codex`, appending
  `{ "lens": "omp", … }` the same way; argument-hint updated.
- [x] 5. **`cr-scan`** (`skills/cr-scan/SKILL.md`): the external section covers `--lens codex|omp`;
  either inside a list gets the existing `error` block.
- [x] 6. **`cr-merge` + `references/merge-contract.md`:** the external clause reads every external
  entry: `External review: codex, omp`, or `External review: codex · skipped: omp — <reason>`.
  Neither counts in `Lenses: L of A`; a codex and an omp finding on the same code converge.
- [x] 7. **Docs:** README section "External reviews through Collegium" with both settings and what
  each sends where; `CONTEXT.md` term "External review" lists both; new
  `docs/adr/0007-omp-external-review.md` (why a second, independent review; why the diff file);
  `codex/host.md` says neither exists under the Codex host; `agents/scanner.md` unchanged (tools
  already fit). Repoint every link to `codex-review.md`. Also added `collegium_run` and `omp_run` to
  the docs site's plugin-options table (EN + PL), which lacked `collegium_run` before.
- [x] 8. CHANGELOG `[Unreleased]`: Added (omp review, `omp_run`), Changed (the diff file for Codex too).

### fd3

- [x] 9. **`workflows/implement-run.js`:** input `ompReview` beside `codexReview`; `EXTERNAL_LENSES =
  ['codex', 'omp']` replaces `CODEX_LENS`; first prepare gets `--codex`/`--omp` per flag, never the
  delta review; `scanLenses` runs one guarded scanner per external entry; the Claude-lens filter drops
  both. Header comment lists `ompReview`.
- [x] 10. **`skills/implement-tasks/SKILL.md`:** in the step-2 batch, when review is not `no` and a
  `ToolSearch` finds the Collegium tools, ask which external reviews to add (Codex, omp, both,
  none), naming where each sends the code and that each adds up to 60 minutes per branch, recommending
  `none` since each sends code off the machine; pass
  `codexReview` and `ompReview` in the Workflow args. This also makes today's Codex review reachable.
- [x] 11. **Tests** (`tests/workflows/implement-review.test.mjs`): omp alone, both, neither; delta never
  gets either flag; a throwing omp scanner never kills the review.
- [x] 12. fd3 README and CHANGELOG `[Unreleased]`, plus the docs site's `/fd3:implement` page (EN + PL).

## Verification

- `node scripts/verify-plugins.mjs`, `claude plugin validate` and `claude plugin test` for
  code-review and fd3 (fd3 workflow tests: `node --test plugins/fd3/tests/workflows/`), via `/verify`.
- Live (changed: `cr-prepare --omp` then `cr-scan --lens omp` in one `claude -p`, since headless
  runs kill `/start-cr`'s background scanners): was `/start-cr` on a small change in a scratchpad repo with `omp_run=always` and omp enabled in
  Collegium (as in the collegium live runs, `--settings` per run, no change to the user's settings):
  `omp.md` delivered, Tally `External review: omp`. Then with no omp palettes: the skip reason is
  Collegium's error. Then both reviews at once.
- Confirmed before step 1: omp's read-only `read` opened a file outside `cwd`, so the diff stays in
  the context dir.
- Not measured: whether either external review finds anything worth its cost; code-review evals
  have no external-review case.
