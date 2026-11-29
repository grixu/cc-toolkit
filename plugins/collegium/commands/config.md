---
description: Set up Collegium's model palettes — detect Codex or oh-my-pi (omp), show their models, and write the tier mapping and exclusions to the user or project config.
allowed-tools: Bash(codex --version) Bash(codex login status) Bash(codex debug models) Bash(omp --version) Bash(omp models --json) Bash(jq *) Read Write AskUserQuestion
---

# /collegium:config

Write Collegium's JSON config: which model each tier (`high`, `medium`, `low`) uses and which models
are excluded, per harness and provider, for the user or for this project. The two files:

- **User**: `${CLAUDE_PLUGIN_DATA}/config.json`. Use this path exactly as written here; never build
  the plugin's data folder by hand, because its name differs between a marketplace install and
  `--plugin-dir`.
- **Project**: `${CLAUDE_PROJECT_DIR}/.claude/collegium.json`. The project file overrides the user
  file field by field.

## 1. Pick the harness

Run `codex --version` and `omp --version` with Bash, one at a time. A command that fails means that
harness is not installed. With neither installed, say so and stop. With both, ask with
`AskUserQuestion` which one to configure: "Codex" or "oh-my-pi (omp)". With one, configure that one.

## 2. Detect and read the catalogue

**Codex:**

1. `codex login status`. When it reports logged out, say so and name `! codex login`; carry on, since
   the config does not need a login.
2. `codex debug models`. Its stdout is JSON with a `models` array. When it fails or is not that JSON,
   show the error with the Codex version from step 1 and stop: it is a diagnostic command whose
   output may change between versions.

Codex has one provider, `openai`; each model is `openai/<slug>`.

**omp:** its catalogue holds hundreds of models, so never print it whole.

1. `omp models --json | jq -c '[.models | group_by(.provider)[] | {provider: .[0].provider, models: length}]'`
   lists the providers and their model counts. An empty list means omp has no provider logged in: say
   to run `! omp login` and stop. A failure or output that is not that JSON: show it with the omp
   version from step 1 and stop.
2. Ask with `AskUserQuestion` (multi-select) which providers Collegium may use. Without `--model`,
   Collegium chooses only among the providers configured here. Offer up to four, putting first
   `openai-codex` (GPT models through a ChatGPT login), `zai` (GLM) and `minimax-code` (MiniMax) when
   listed, then the providers the current config already names. "Other" takes a comma-separated list.
3. For each chosen provider run
   `omp models --json | jq -c '[.models[] | select(.provider == "<provider>") | {id: .selector, thinking}]'`.

## 3. Show the palette

One table per provider, a row per model, in the catalogue's order. Codex:

| Model | Efforts | Default effort | Hidden |
|---|---|---|---|
| `openai/<slug>` | each `supported_reasoning_levels` `effort` | `default_reasoning_level` | `hidden` when `visibility` is `hide` |

omp: `Model` (`selector`) and `Efforts` (`thinking`, or "none" when it is null). omp reports neither
a default effort nor hidden models. For a provider with more than 40 models, show the 40 whose ids
look newest and say how many were left out; the user can name any other through "Other".

Below it, say that a hidden model is left out of the palette unless it is mapped to a tier, and that a
mapped model is kept even when it is excluded.

## 4. Read the current config

Read both files. A missing file is an empty config. A file that is not valid JSON, or that has a field
outside the shape in step 6, is an error naming the file and the field: show it and stop, because
Collegium refuses to run on it too and the user has to fix it first.

Show what each file maps today under `harnesses.<harness>.palettes` (tiers and exclusions per
provider), or "nothing set".

## 5. Ask

Ask with `AskUserQuestion`, in one call when it fits:

1. **Scope**: "User (every project)" or "This project (`.claude/collegium.json`)".
2. **High tier**, **Medium tier**, **Low tier**: one question each. Offer up to three models from the
   palette that suit the tier (the larger, slower models for high, the smaller, faster ones for low,
   judging by the id), the current mapping first when one exists, and "Leave unmapped". The user can
   type any other `provider/model` through "Other".
   - For Codex the models come from `openai`.
   - For omp, a tier may take a model of any chosen provider, and each tier maps one model. Suggest
     high `openai-codex/gpt-6.2-sol`, medium `zai/glm-5.4`, low `minimax-code/MiniMax-M3.1-Flash`
     when they are in the palette.

Then ask, in a second call:

3. **Exclusions** (multi-select): up to four non-hidden models the user may want Collegium never to
   choose, current exclusions first, plus "None". "Other" takes a comma-separated list of
   `provider/model` ids. For an omp provider with no tier mapped here, its unexcluded models all
   compete, so offer its exclusions.

An answer naming a model that is not in the palette: say so and ask that question again.

## 6. Write

Start from the chosen file's current content (step 4) and change only
`harnesses.<harness>.palettes`; keep `harnesses.order`, `harnesses.disabled`, `decision` and every
other harness as they are. Each tier goes under the palette of its model's provider (the part before
the first `/`). Every chosen omp provider gets a palette entry, even one with no tier mapped (`{}`),
because a named palette is what lets Collegium choose from it; a provider the user no longer chose is
removed. Set `tiers` to the mapped tiers only (an unmapped tier is left out) and `exclude` to the
chosen exclusions of that provider (an empty list for "None"). The file's shape:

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
        "openai-codex": { "tiers": { "high": "openai-codex/gpt-6.2-sol" }, "exclude": [] },
        "zai": { "tiers": { "medium": "zai/glm-5.4" }, "exclude": [] },
        "minimax-code": { "tiers": { "low": "minimax-code/MiniMax-M3.1-Flash" }, "exclude": [] }
      }
    }
  },
  "decision": { "backend": "auto" }
}
```

- `harnesses` holds `order` and `disabled` (arrays of harness ids) and one object per harness, which
  holds only `palettes`; each palette holds only `tiers` and `exclude`.
- `tiers` keys are only `high`, `medium` and `low`; every model is a `provider/model` id.
- `decision.backend` is `auto`, `typesafe` or `gemini`.

Write the whole file with `Write`, pretty-printed with two-space indentation, then show what was
written and its path.

## 7. Say whether the harness is on

The switches are `${user_config.codex}` for Codex and `${user_config.omp}` for omp. Read the one of
the harness you configured. Unless it reads exactly `true` (text still starting with
`${user_config.` means it was never set, which is off), say: "<Harness> is not enabled yet. Turn it
on with `/plugin configure collegium`; enabling it is your consent to send the task and the code it
reads to <vendor>." The vendor is OpenAI for Codex, and for omp the providers configured above. When
the merged config lists the harness in `harnesses.disabled`, say which file turns it off.
