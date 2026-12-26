# collegium

Hands a task to another coding agent you have installed, OpenAI Codex or the oh-my-pi CLI, while you keep working, and brings back its answer with the assumptions and open questions it had. Each agent stays off until you enable it in /plugin configure, because a run sends your code to that agent's model provider.

You give Collegium a task, a skill to follow, or a question. It starts the agent in the background,
lets you keep working, and tells the session when the agent is done. The result comes back as an
envelope: a status, a summary, the answer, and the assumptions and open questions the agent had. The
agent reads your checkout without changing it, unless you ask it to write, and then it writes in a
git worktree of its own.

Two agents (harnesses) are supported:

- **Codex** (`codex`): OpenAI's models through the Codex CLI.
- **oh-my-pi** (`omp`): any model of the providers you are logged in to in omp, such as
  `minimax-code/MiniMax-M3.1-Flash`, `zai/glm-5.4` or the GPT-6.2 family through a ChatGPT login
  (`openai-codex/gpt-6.2-sol`, `openai-codex/gpt-6.2-astra`).

## Requirements

- Claude Code 2.1.327 or later, with mods turned on. Collegium reads its data folder through
  `$.process.hookEnv()`, which older versions lack. On a Team or Enterprise plan, an admin setting
  such as `allowManagedModsOnly` can turn off mods that you install.
- At least one harness on your `PATH`:
  - the [OpenAI Codex CLI](https://github.com/openai/codex), tested with 0.169.0; sign in with
    `codex login`;
  - [oh-my-pi](https://github.com/can1357/oh-my-pi) (`omp`), tested with 19.3.0; log in to each
    provider with `omp login` or its API key variable (`ZAI_API_KEY`, `MINIMAX_CODE_API_KEY`, …).
- git, for the write modes.

## Installation

```
/plugin marketplace add grixu/cc-toolkit
/plugin install collegium@cc-toolkit
```

## Enabling a harness

Each harness is off by default and has its own switch in `/plugin configure collegium`: `codex` and
`omp`. Turning one on sends the task and the code that agent reads to its model vendor.

Until you do, every run on that harness stops before it starts and says `Codex detected, enable it
in /plugin configure.` (or the same for omp). A harness listed in `harnesses.disabled` in a config
file (see below) stays off even when the switch is on; a config file can turn a harness off, never on.

### What leaves your machine

- **To OpenAI** (Codex), or **to the provider of the chosen model** (omp: MiniMax, Z.ai, OpenAI,
  OpenRouter, …), on every run: the task, the skill file when you pass one, and whatever files and
  command output the agent reads in the directory it works in.
- **To the decision backend**, when Collegium picks the model or effort for you: the task text and
  the list of models. That is TypeSafe or Gemini when you set one of their keys (see
  [Choosing the model and effort](#choosing-the-model-and-effort)), otherwise Claude Haiku through
  your Claude Code session.

Pass both `--model` and `--effort` and nothing goes to a decision backend.

## Usage

### `/collegium:run`

```
/collegium:run [--harness h] [--model provider/model] [--effort e] [--write worktree|branch|merge] [--skill <path>] [--wait] <task>
```

Examples:

```
/collegium:run Review the error handling in src/sync/ and list the paths that swallow errors
/collegium:run --model openai/gpt-6.1-sol --effort high --write branch Port the retry helper to the new HTTP client
/collegium:run --harness omp --model zai/glm-5.4 Review the error handling in src/sync/
/collegium:run --skill .claude/skills/audit/SKILL.md src/payments
```

The skill starts the run, prints its id with the model and effort chosen, and ends its turn. Keep
working; when the agent finishes, Collegium posts `Collegium run <id> finished: <state>.` into the
session, and Claude fetches and shows the envelope. Claude presents it as the agent's work and does
not act on it unless you ask.

- `--harness`: `codex` or `omp`. Without it, the first enabled harness in `harnesses.order` runs
  (Codex first when the order is not set).
- `--model`, `--effort`: fix the model (`provider/model`: `openai/<slug>` on Codex, an omp
  selector such as `minimax-code/MiniMax-M3.1-Flash` on omp) or the reasoning effort (omp's
  thinking level). Leave either out and Collegium chooses it.
- `--write`: let the agent change files (see [Write modes](#write-modes)). Without it, the agent
  runs read-only on your checkout.
- `--skill <path>`: the agent reads that `SKILL.md` and follows it, with the task as its arguments.
- `--wait`: Claude does not end its turn after the launch; it waits up to ten minutes at a time
  until the run ends, then shows the envelope. Use it in a headless `claude -p` session, which
  exits when its turn ends and would take the run down with it.

A run that cannot start says why and how to fix it: the harness not installed, not enabled, logged
out (`! codex login`, `! omp login`), an unknown model or effort, no omp provider configured, or a
broken config file.

A run gets 60 minutes before the agent is killed and the run ends as `timeout`. The run's files live
next to your repository, in `<repo>.collegium/<id>/`, and are removed once the result is delivered.

### Write modes

| Mode | What the agent writes to | What you get back |
|---|---|---|
| none (default) | nothing: read-only on your checkout | the envelope |
| `worktree` | a detached git worktree of its own | the worktree's path, kept for you to inspect |
| `branch` | a worktree on branch `collegium/<id>`, committed and removed when the agent ends | the branch and its diffstat |
| `merge` | as `branch`, then merged into your checkout | the branch and its diffstat; `conflict` when the merge conflicts or git refuses it over your changes; `failed` when it fails otherwise |

A `merge` run that conflicts aborts the merge and keeps the branch for you to merge. It also leaves
the branch unmerged when a merge of yours is already in progress, or when git refuses to merge over
your uncommitted changes.

A write-mode run that does not end `done` is neither committed nor merged, so half-done work never
reaches your checkout. A `worktree` run keeps its worktree as the agent left it; a `branch` or `merge`
run leaves its branch as it started. The result's `note` says which.

How each harness keeps to these limits:

- **Codex** runs in its own sandbox: `read-only` without a write mode, `workspace-write` (the
  worktree only, no network) with one.
- **omp** has no sandbox. A read-only run gets only omp's `read`, `grep` and `glob` tools, under an
  approval mode that refuses everything else, so it cannot run a command either. A write run is
  `yolo`: omp may run any command, and nothing stops it writing outside the worktree or using the
  network. Use omp's write modes only on work you would let it do in your own shell.

### `/collegium:config`

Sets which model each tier uses and which models Collegium never picks. It asks which installed
harness to configure. For Codex it runs `codex login status` and `codex debug models` and shows
Codex's models with the hidden ones marked. For omp it lists the providers you are logged in to,
asks which ones Collegium may use, and shows their models. Then it asks whether to write the user or
the project file, asks for the tier mapping and the exclusions, and writes the file. It ends by
saying whether the harness is enabled.

## Choosing the model and effort

Without `--model`, Collegium picks among the models you mapped to tiers (`high`, `medium`, `low`)
or, with no mapping, among every model the harness lists that is not hidden or excluded. Without
`--effort`, it picks among the efforts the model supports; a model with none runs at the harness's
default. The launch line says who chose: `caller`, `typesafe`, `gemini` or `haiku`.

omp lists every model of every provider you are logged in to, often hundreds. So without `--model`,
an omp run chooses only among the providers named under `harnesses.omp.palettes`: their tier-mapped
models compete together, and a named provider without a tier mapping adds all its unexcluded models.
With no omp provider configured, the run asks you to run `/collegium:config` or pass `--model`.
A sensible mapping is high `openai-codex/gpt-6.2-sol`, medium `zai/glm-5.4`, low
`minimax-code/MiniMax-M3.1-Flash`.

The decision backend is set by `decision.backend` in the config file:

| `decision.backend` | Backend |
|---|---|
| `auto` (default) | Gemini when `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY` is set, else TypeSafe when `TYPESAFE_API_KEY` is set |
| `typesafe`, `gemini` | that backend; its key must be set |

Keys come only from environment variables. `auto` asks Gemini first: on a 26-task check it picked the labelled tier 17 times, Jev 12 to 15. The set is small,
so the margin is thin.

TypeSafe is asked with `jev-1.16.0` and Gemini with `gemini-decision-2`, each in its own wording. High is for work
whose approach is still open, medium for carrying out something already settled, low for small mechanical work. In
our tests neither backend picked low, and Jev still leaned towards high, so pass `--model` when the tier matters.

With no key, or when the backend fails or answers outside the list, Collegium asks Claude Haiku.
When Haiku names no usable model either, Codex runs with its own default model, and omp takes the
medium-tier model, else the first candidate, so it stays within the configured providers. An effort
Haiku cannot give is left to the agent's default.

## Configuration file

Two JSON files, both optional. The project file overrides the user file field by field.

- **User**: `config.json` in the plugin's data folder (`${CLAUDE_PLUGIN_DATA}`). `/collegium:config`
  writes it there; the folder's name differs between a marketplace install and `--plugin-dir`.
- **Project**: `.claude/collegium.json` in the project.

```json
{
  "harnesses": {
    "order": ["codex", "omp"],
    "disabled": [],
    "codex": {
      "palettes": {
        "openai": {
          "tiers": { "high": "openai/<slug>", "medium": "openai/<slug>", "low": "openai/<slug>" },
          "exclude": ["openai/<slug>"]
        }
      }
    },
    "omp": {
      "palettes": {
        "openai-codex": { "tiers": { "high": "openai-codex/gpt-6.2-sol" } },
        "zai": { "tiers": { "medium": "zai/glm-5.4" } },
        "minimax-code": { "tiers": { "low": "minimax-code/MiniMax-M3.1-Flash" } }
      }
    }
  },
  "decision": { "backend": "auto" }
}
```

| Field | Meaning | Merge |
|---|---|---|
| `harnesses.order` | the harness a run uses when `--harness` is not given: the first enabled one | project replaces user |
| `harnesses.disabled` | harnesses turned off | union of both files |
| `harnesses.<id>.palettes.<provider>` | a provider the harness may choose from; for omp, the only ones it chooses from without `--model` | per field below |
| `harnesses.<id>.palettes.<provider>.tiers` | `high`, `medium`, `low` → a `provider/model` id of that provider | per tier, project wins |
| `harnesses.<id>.palettes.<provider>.exclude` | models never picked | project replaces user |
| `decision.backend` | `auto`, `typesafe` or `gemini` | project wins |

A model mapped to a tier is kept even when it is hidden or excluded. Any other field, or a value of
the wrong shape, is an error naming the file and the field, and no run starts until it is fixed.

## Tools

The skill drives three tools, which other plugins and your own prompts can call too. They are
deferred: load them with `ToolSearch` (`select:mcp__collegium__collegium_run,mcp__collegium__collegium_status,mcp__collegium__collegium_result`).

### `mcp__collegium__collegium_run`

Starts a run and returns at once.

| Input | Meaning |
|---|---|
| `task` (required) | what to do, or the skill's arguments when `skill` is given |
| `skill` | absolute path of a `SKILL.md` to read and follow |
| `harness` | `codex` or `omp`; default the first enabled one in `harnesses.order` |
| `model`, `effort` | `provider/model` and an effort it supports; chosen when left out |
| `write` | `worktree`, `branch` or `merge` |
| `cwd` | absolute directory the agent works in; default the session's git top level |
| `result_schema` | a strict JSON Schema for the envelope's `result` |
| `timeout_minutes` | at least 1; default 60 |

Returns `{ id, harness, model, effort, chosenBy, mode, runDir }`, or, before launch, an error string
that names the fix. When the main session started the run, Collegium posts `Collegium run <id>
finished: <state>. Call collegium_result.` into it when the run ends. A run a subagent starts posts
no notice: the subagent waits for it with `collegium_result`.

### `mcp__collegium__collegium_status`

Input `{ id }`. Returns the state, elapsed time and deadline in seconds, the model and effort, and
the agent's last three messages and last five commands (on omp, each tool call counts as a command).

### `mcp__collegium__collegium_result`

Input `{ id, wait_seconds? }`. With `wait_seconds` (at most 600) it waits that long for the run to
end; a run still going returns `{ id, state: "running", elapsedSec }`, so call again. An ended run
returns `{ id, state, envelope?, branch?, diffstat?, worktree?, reason?, note? }` and its run
directory is removed, so a second call answers "unknown id".

`state` is `done`, `blocked`, `failed`, `timeout` or `conflict`. The envelope:

| Field | Meaning |
|---|---|
| `status` | `done`, `blocked` or `failed` |
| `summary` | what the agent did, or why it is blocked |
| `result` | the answer: a string (or `null`), or JSON matching `result_schema` |
| `assumptions` | the choices the agent made where the task was unclear, since nobody answers its questions |
| `open_questions` | what the agent could not settle |

Codex enforces the envelope's schema. omp has no such option: the schema goes into its system
prompt, and Collegium takes the JSON out of the final reply, so a model that answers without it
ends the run `failed` with "unparsable final message".

A `failed` run without an envelope carries a `reason`: the agent's own error message when its turn
failed, a launch error, the process ending without a readable final message, a failure in
Collegium's own bookkeeping of the run, or the session that started it closing before it ended.
