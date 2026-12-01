# collegium: omp (oh-my-pi) harness with MiniMax, GLM and GPT-6.2

## Context

Collegium 0.1.0 runs work only on Codex. The spec kept every harness fact behind `HarnessAdapter`
(`plugins/collegium/hooks/harness.ts`) so oh-my-pi could follow (SPEC D5, D8). Goal: a second
harness, `omp`, that runs `minimax-code/MiniMax-M3.1-Flash`, `zai/glm-5.4` and the GPT-6.2 family
(`openai-codex/gpt-6.2-sol`, `openai-codex/gpt-6.2-astra`, through the ChatGPT login omp already
holds), and lets the decision model choose among them.

Probed on this machine (omp 19.3.0):
- `omp models --json` → `{"models":[{provider,id,selector,thinking:[efforts]|null,…}]}`, only
  providers with auth (~760 models: openrouter, amazon-bedrock, openai, zai, minimax-code,
  openai-codex). All three targets are there; `omp usage` shows minimax-code, openai-codex, zai logged in.
- `omp -p --mode json --no-session --no-title --tools read,grep,glob --approval-mode always-ask
  --model minimax-code/MiniMax-M3.1-Flash --thinking low "<prompt>" </dev/null` works. NDJSON events:
  `session`, `message_end {message:{role,stopReason,content[]}}`, `tool_execution_start {toolName,args}`,
  `agent_end {isTerminal, messages}`. Final answer = last assistant `text` in the terminal `agent_end`.
- Built-in tools: read, bash, edit, ast_grep, ast_edit, glob, grep, find, lsp, write, eval, task, … .
- Approval: `always-ask` auto-approves `read` tier; a prompt with no UI is refused. `yolo` approves all.
  No filesystem sandbox exists.

User decisions (2026-11-29):
- Write modes on omp run **`--approval-mode yolo`** (bash allowed; no containment outside the worktree).
- Without `--model`, the choice spans **every provider configured under `harnesses.omp.palettes`**;
  tier-mapped models of all of them compete. No omp palette configured → error pointing to
  `/collegium:config`. Config schema unchanged; Codex path unchanged.

## Steps

- [x] **omp adapter** — new `plugins/collegium/hooks/omp.ts`, same shape as `hooks/codex.ts`:
  - `detect`: `omp --version` → `omp/19.3.0`, version after `/`.
  - `catalogue`: `omp models --json`, one `Palette` per `provider`, `id = selector`, `hidden: false`,
    `efforts = thinking ?? []`; a failure names the omp version (as `codex.ts:47-57`).
  - `prepare`: `{}`.
  - `loginStatus`: no omp auth-check command exists; logged in = `omp models --json` lists ≥1 model;
    fix `! omp login`. A provider not logged in surfaces as "unknown model" from the catalogue.
  - `invocation`: `omp -p --mode json --no-session --no-title --cwd <dir> [--model <id>]
    [--thinking <effort>] --append-system-prompt <schemaPath> <prompt>`; read-only adds
    `--approval-mode always-ask --tools read,grep,glob,ast_grep,lsp`; write adds `--approval-mode yolo`.
    Confirm by probe that `--append-system-prompt <file>` inlines the schema; else attach `@<schemaPath>`.
    Changed: read-only tools are `read,grep,glob` — `ast_grep` made omp exit ("unavailable in this
    session"). Schema append confirmed on MiniMax, GLM-5.4 and GPT-6.2 Sol; `--` before the prompt works.
    `finalMessage` reads the last assistant `message_end`, since `agent_end` repeats the whole
    conversation on one line and can pass the tail read.
  - `parseEvent`: `message_end` with assistant text → `message`; `tool_execution_start` → `command`
    (`toolName` + bash `command` / path arg); assistant `stopReason` `error|aborted` → `failed` with
    `errorMessage`.
  - `finalMessage`: tail `events.jsonl`, last `agent_end` with `isTerminal !== false`, last assistant
    text; strip a ```json fence so `parseEnvelope` (`hooks/runs.ts:312`) reads it.
- [x] **Model contract** — `Model.defaultEffort` becomes optional (omp reports none); `describe` in
  `hooks/choose.ts:77` omits it; a model with no efforts skips the effort question and passes no
  `--thinking`.
- [x] **Dispatch** — add `omp` branches in `hooks/adapters.ts`; `ADAPTERS`/`NAMES` in
  `hooks/register.ts:29-30` gain `omp`/`oh-my-pi` (the `harness` enum follows).
- [x] **Empty stdin for every harness** — wrapper in `hooks/runs.ts:233` becomes
  `exec "$@" </dev/null >> events.jsonl` (omp `-p` blocks on an open stdin; Codex D46 wants it empty too).
- [x] **Cross-provider choice** — `register.ts:168-179`: with `--model`, unchanged (palette by provider
  prefix). Without it, when the harness has more than one palette: take the palettes named in
  `config.palettes[harness]`, error if none. `choose.ts`: `ChoiceRequest` takes a list of
  `{palette, config}`; with one entry, behaviour and candidate keys stay exactly as now (TypeSafe evals
  hash request bodies); with several, candidates are each palette's tier models (or its effective
  models when it maps no tier), keyed by model id, described as `tier <t> · <id>; efforts …`.
- [x] **Messages** — replace hard-coded "Codex" in `hooks/runs.ts:339` (`leftUnmerged`) and the tool
  descriptions/`cwd` text in `register.ts` with the harness name.
- [x] **Consent switch** — `userConfig.omp` boolean in `.claude-plugin/plugin.json`, default false:
  "sends the task and the code omp reads to the model providers you configure (e.g. MiniMax, Z.ai, OpenAI)".
- [x] **`/collegium:config`** (`commands/config.md`) — ask the harness first. For omp: `omp --version`,
  `omp models --json` filtered with `jq` to provider counts; ask which providers (multi-select, the
  three targets' providers first); per chosen provider show its models and ask tiers/exclusions;
  write `harnesses.omp.palettes.<provider>`. Suggested mapping: high `openai-codex/gpt-6.2-sol`,
  medium `zai/glm-5.4`, low `minimax-code/MiniMax-M3.1-Flash`. Add `Bash(omp --version)`,
  `Bash(omp models*)`, `Bash(jq*)` to `allowed-tools`; step 6 reports both switches.
- [x] **run skill** — `skills/run/SKILL.md`: `--harness codex|omp`, `! omp login` fix, wording beyond Codex.
- [x] **Tests** (`claude-code/testing`, stubs as in `tests/host.ts`): new `tests/omp.test.ts`
  (argv read-only/write, model/thinking flags, catalogue parsing incl. `thinking: null`, events, final
  message with and without fence, failed stopReason); `tests/choose.test.ts` cross-palette cases and
  an unchanged single-palette request body; `tests/register.test.ts` omp not enabled, no omp palette
  configured, `--model zai/glm-5.4`.
- [x] **live-check** — `scripts/live-check.sh` takes `HARNESS=omp` and a model list; one read-only run
  per target model, one `--write branch` run on MiniMax.
  Changed: one model per invocation (`MODEL=`), plus a `noedit` run that checks the checkout stays clean.
  Run by hand on 2026-11-29 with omp switched on through `claude -p --settings` (read-only GLM-5.4,
  GPT-6.2 Sol, MiniMax; noedit; branch; cross-provider choice; no palette). The noedit run found that
  MiniMax hunts for a write path for over 10 minutes; the read-only prompt now tells the model its
  limits, after which it ends `blocked` at once.
- [x] **Docs** — README (requirements: omp ≥19.3 with providers logged in; what leaves the machine per
  provider; omp write mode has no sandbox; config example with `omp`), CHANGELOG `[Unreleased]`
  (Added: omp harness). New plugin description through `/compound-writing:cw-scribe`, `cw-reader`,
  `cw-ai-check`, identical in `plugin.json` and `.claude-plugin/marketplace.json`; add `omp`, `minimax`,
  `glm` tags/keywords. No version bump.

## Verification

- `node scripts/verify-plugins.mjs`, `claude plugin validate plugins/collegium`,
  `claude plugin test plugins/collegium` (the `verify` skill runs all three); ShellCheck on live-check.sh.
- Live: enable omp in `/plugin configure collegium`, map tiers with `/collegium:config`, then
  `HARNESS=omp plugins/collegium/scripts/live-check.sh` — expect a `done` envelope for
  MiniMax-M3.1-Flash, glm-5.4 and gpt-6.2-sol, a `collegium/<id>` branch with diffstat for the write
  run, and a read-only run that cannot edit (ask it to create a file; envelope blocked/failed, checkout clean).
- Run MiniMax trials sequentially (Token Plan 429s at ~6 parallel runs).

## Out of scope / follow-ups

- code-review's scanner and fd3 call Collegium with Codex wording/`codex.md`; offering omp there is a
  separate change.
- omp reads Claude Code's user config when `CLAUDE_CONFIG_DIR` is set (ccs instances); not isolated here.
