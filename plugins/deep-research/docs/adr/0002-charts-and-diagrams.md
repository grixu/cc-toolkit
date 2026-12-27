# Charts and diagrams: own SVG generator by default, an optional skill behind one adapter contract

Status: proposed

## Context

A deep-research report needs two kinds of figure. **Charts** show verified numbers
(prices, limits, trends). **Diagrams** show a process or an architecture. Both must render
inside a claude-artifacts page and offline: no script, no CDN, no web font. The report's
look comes from `assets/report/tokens.css` (`--dr-*` custom properties with
`light-dark()` pairs), and `report.css` already has a figure slot (`.dr-figure`,
`.dr-figure__body svg`) that a separate step fills.

Three skills were run on the same data, the GitHub-hosted runner price per minute (a bar
chart) and the five-step research pipeline (a flow diagram). The analyses and outputs are
in the session scratchpad (`step6/{diagram-design,archify,fireworks-tech-graph}/`).

| | diagram-design 2.6.129 | archify 3.4.0 | fireworks-tech-graph 1.2.0 |
|---|---|---|---|
| Numeric charts | Yes, but the model writes every coordinate by hand; no verifier for bars | Only inside a full explainer page (Pele, 480×260); no chart-only output | None; bars built from nodes truncate their labels ("L…") |
| Diagrams | 45 types, best-looking output of the three | 10 native types, clean left-to-right flow | 12 styles, readable cards |
| How it is driven | A skill, not a CLI; two interactive gates; output differs run to run | Node CLI, JSON in, `--json` diagnostics, no prompts | Python CLI, JSON in, no prompts; agent supplies x/y for every node |
| Embeddable SVG | `export_svg.py --system-fonts`, then `self_check.py --offline`; ids namespaced by slug | `export-svg` gives ~200 KB (7 embedded fonts); fails with `svg/missing-xmlns` on a workflow without `phases` | Plain inline SVG; export runs an allowlist sanitizer |
| Colour | Hex baked per element; dark needs a second diagram | Diagram: hex per theme. Chart SVG: `--pele-*` variables | Hex baked; `style_overrides` undocumented |
| Validation | a11y contract, viewBox containment, no remote assets, geometry | schema, check, browser-check; errors carry a repair example | strict text fit, collisions, markers; `check` and export disagree |
| Runtime | Python stdlib (PNG: Playwright) | Node >= 18; update check writes `~/Library/Caches/archify-skill` unless disabled | Python stdlib (PNG: cairosvg) |
| Licence | MIT | Apache-2.0 | MIT |

All three analyses reached the same verdict: usable for diagrams, wrong for numeric
charts, and none colours its output through the host's tokens.

## Options

1. **Delegate every figure to one skill.** Rejected: none draws verified numbers to a
   computed scale, and all bake hex colours, so the figure ignores the report's theme and
   dark mode.
2. **Vendor a chart engine** (archify's Pele chunks or similar). Rejected: a dependency
   for about a hundred lines of arithmetic, and it brings its own colour system.
3. **Own zero-dependency SVG generator for every figure, plus an optional skill for
   diagrams behind a fixed adapter contract.** Chosen.

## Decision

### 1. OOTB path: own SVG generator in Node

A Node module in the plugin, with no dependencies, turns one figure spec (section 3) into
one inline `<svg>` string (`compare-table` excepted, below). Same spec in, same bytes out, so it is unit-testable against the
claim values. Kinds:

- `hbar`: horizontal bar chart (labels sit left of the bar, so long category names fit).
- `grouped-bar`: horizontal grouped bars, at most 3 series.
- `line`: one or more series over an ordered x axis, labelled at the line end.
- `compare-table`: comparison table with one highlighted row or column. The one kind that
  is not SVG: the module emits an HTML `<table>` styled by `report.css`, because a table's
  text must stay selectable, wrap on narrow screens and be read cell by cell by a screen
  reader. Same spec, validator and sanitizer rules otherwise.
- `flow`: simple left-to-right flow, at most 7 nodes in one row, straight arrows, optional
  edge labels; no fan-out layout.

Colour comes only from the report's tokens. The SVG carries class names
(`dr-chart__bar`, `dr-chart__bar--accent`, `dr-chart__axis`, `dr-chart__label`, …) and
no `fill`/`stroke` colour value and no `<style>`; `report.css` maps those classes to
`var(--dr-accent)`, `var(--dr-border-strong)`, `var(--dr-text-muted)` and the font tokens.
So light/dark, print and a repo design from `setup` apply to figures with no extra work.

Rules borrowed from the three skills:

| Rule | Source |
|---|---|
| `role="img"`, `<title>` and `<desc>` with ids, `aria-labelledby` on the root; `<desc>` lists every value in text | diagram-design (a11y contract) |
| Numeric axis starts at zero; value label on every bar; unit in the axis title | diagram-design (`type-bar.md`) |
| One accent at most per figure (the recommended or focal datum); everything else neutral | diagram-design (1–2 focal accents), tightened to one |
| Strict text mode: a label that does not fit fails generation instead of rendering "L…"; the generator measures with a fixed per-character width and widens the label column up to a cap before failing | fireworks-tech-graph (`text_policy: "strict"`) |
| Sanitizer allowlist on every SVG that enters the report (ours and a skill's): no `<script>`, `<foreignObject>`, `on*` attributes, `<image>`, `href`/`url()` other than a `#` fragment, `@import`; one allowlist used by both the validator and the embed step. OOTB SVGs carry no `<style>` at all; a skill's `<style>` is transformed, not rejected (section 2) | fireworks-tech-graph (`sanitize_svg`), fixing its split between `check` and export |
| Validator returns machine-readable errors with a repair hint (`{code, path, message, fix}`, e.g. "unit missing on datum 2; add `unit` or set it on the spec") | archify (`diagnostics[]` with `supportedFixes`) |
| Every `id` in a figure is prefixed with the figure's slug (`fig-runner-price-title`), and `url(#…)`/`href="#…"` references are rewritten to match, so several inline SVGs never collide on `marker` or `title` ids | diagram-design (slug namespacing); archify's generic `arrowhead` ids show the risk |
| Content stays inside the `viewBox`; complexity caps per kind (bars ≤ 12, series ≤ 3, flow nodes ≤ 7) | diagram-design (`self_check.py`, caps) |

### 2. Adapter contract for a skill chosen in `/deep-research:setup`

`setup` lists the installed skills it can drive and stores the choice in
`.claude/deep-research.json`. A chosen skill handles **`flow` diagrams only**; charts and
`compare-table` always take the OOTB path, because none of the three draws numbers to a
computed scale.

- **Input:** the same figure spec as the OOTB path (section 3).
- **Output:** exactly one SVG document, which the embed step sanitizes (allowlist above),
  namespaces (id prefixing) and inlines into `.dr-figure__body`. HTML pages, PNGs and viewer
  chrome are never embedded.
- **`<style>` in a skill SVG:** an inlined SVG's `<style>` applies to the whole page, and id
  prefixing does not cover class selectors. The embed step therefore drops every
  `@font-face` rule (text falls back to the report's `--dr-font-ui` stack; this also cuts
  archify's figure from ~200 KB to a few KB) and prefixes every remaining selector with the
  figure's root id (`#fig-pipeline .node`), so the skill's rules reach only its own figure.
  A rule the step cannot scope (`:root`, `html`, `body`, an at-rule other than `@media`)
  fails validation.
- **Fallback:** if the skill fails, times out, returns anything but one SVG, or the SVG
  fails the sanitizer or validator, the figure is drawn by the OOTB generator and the
  method section records the fallback and its first error code. One retry with the repair
  hint first, no more.
- **Accepted trade-off:** a skill's diagram keeps its own palette and does not follow the
  report's dark mode. The user opted into that look in `setup`.

Per-skill invocation notes:

- **archify:** map `nodes`/`edges` to a `workflow` candidate deterministically (no LLM
  needed) and run `archify export-svg workflow <candidate.json> <out.svg> --theme light
  --json --no-update-notice`, with `ARCHIFY_UPDATE_CHECK_DISABLED=1` to turn the update check
  off (that this also stops the cache write under `export-svg` is not yet verified). The candidate must hold at least one `phase` (all nodes in
  it): without one, `export-svg` fails with `svg/missing-xmlns`. Rename the legend roles
  via `meta.legend.entries.<kind>.label`. Its SVG embeds 7 fonts as `@font-face` data URIs
  (~200 KB); the embed step strips them.
- **diagram-design:** a skill, not a CLI, so a subagent runs it with a headless prompt
  ("no questions, keep defaults, proceed on noted assumptions") and a pre-seeded profile
  (`~/.diagram-design/profiles/<slug>.md` plus the project marker) built from the report
  tokens, so neither interactive gate fires. The diagram is hand-authored by that agent,
  so output differs per run and costs a few reference files of context per figure. Export
  with `export_svg.py --system-fonts` and require `self_check.py --offline` to pass.
  Numeric charts are not delegated to it. Record the skill version in the run state;
  upstream ships patch releases daily.
- **fireworks-tech-graph:** diagrams only. The adapter computes explicit `x`/`y`/`width`/
  `height` for every node (it has no auto-layout), uses `mode: flowchart`, renders with
  `text_policy: "strict"` and takes the SVG from `render`; `check` alone is not enough,
  since its export sanitizer is stricter. Python 3 stdlib only on this path.

### 3. Figure spec the synthesizer emits

The writer emits one spec per `chart`/`diagram` marker. Only claims marked verified feed
it; a number that is not verified does not appear in a figure, and a spec with no verified
data is dropped with a line in the method section.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["id", "kind", "title", "source_ids"],
  "additionalProperties": false,
  "properties": {
    "id": { "type": "string", "pattern": "^[a-z0-9-]+$" },
    "kind": { "enum": ["hbar", "grouped-bar", "line", "compare-table", "flow"] },
    "title": { "type": "string", "maxLength": 90 },
    "unit": { "type": "string" },
    "source_ids": { "type": "array", "items": { "type": "string" }, "minItems": 1 },
    "accent": { "type": "string", "description": "label, series or node id to highlight; at most one" },
    "series": { "type": "array", "items": { "type": "string" }, "maxItems": 3 },
    "data": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["label", "value", "claim_id", "source_ids"],
        "additionalProperties": false,
        "properties": {
          "label": { "type": "string" },
          "series": { "type": "string" },
          "value": { "type": "number" },
          "claim_id": { "type": "string" },
          "unit": { "type": "string" },
          "source_ids": { "type": "array", "items": { "type": "string" }, "minItems": 1 }
        }
      }
    },
    "nodes": {
      "type": "array",
      "maxItems": 7,
      "items": {
        "type": "object",
        "required": ["id", "label"],
        "additionalProperties": false,
        "properties": {
          "id": { "type": "string" },
          "label": { "type": "string" },
          "detail": { "type": "string" },
          "source_ids": { "type": "array", "items": { "type": "string" } }
        }
      }
    },
    "columns": { "type": "array", "items": { "type": "string" }, "minItems": 2 },
    "rows": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["label", "cells"],
        "additionalProperties": false,
        "properties": {
          "label": { "type": "string" },
          "cells": {
            "type": "array",
            "items": {
              "type": "object",
              "required": ["value", "claim_id", "source_ids"],
              "additionalProperties": false,
              "properties": {
                "value": { "type": ["number", "string"] },
                "unit": { "type": "string" },
                "claim_id": { "type": "string" },
                "source_ids": { "type": "array", "items": { "type": "string" }, "minItems": 1 }
              }
            }
          }
        }
      }
    },
    "edges": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["from", "to"],
        "additionalProperties": false,
        "properties": {
          "from": { "type": "string" },
          "to": { "type": "string" },
          "label": { "type": "string" }
        }
      }
    }
  },
  "oneOf": [
    { "properties": { "kind": { "const": "flow" } }, "required": ["nodes", "edges"] },
    { "properties": { "kind": { "const": "compare-table" } }, "required": ["columns", "rows"] },
    { "properties": { "kind": { "enum": ["hbar", "grouped-bar", "line"] } }, "required": ["data", "unit"] }
  ]
}
```

The validator adds what the schema cannot express: every `source_ids` entry exists in the
report's source list; every datum's and cell's `source_ids` entry also appears in the
spec's `source_ids`; every `claim_id` names a claim marked verified, and the datum's
`value` (and `unit`) equals that claim's number; each row of a `compare-table` has one cell
per entry in `columns`; `accent` and
`edges[].from/to` point at existing labels or nodes; `series` is set on every datum of a
`grouped-bar` or multi-series `line`. The figure caption lists the source ids as the
report's `[n]` citation chips.

Example (the eval's runner question):

```json
{
  "id": "runner-price",
  "kind": "hbar",
  "title": "GitHub-hosted runner price per minute",
  "unit": "USD/min",
  "accent": "Linux 2-core x64",
  "source_ids": ["S1"],
  "data": [
    { "label": "Linux 2-core x64", "value": 0.006, "claim_id": "C3", "source_ids": ["S1"] },
    { "label": "Linux 2-core arm64", "value": 0.005, "claim_id": "C4", "source_ids": ["S1"] },
    { "label": "Windows 2-core x64", "value": 0.010, "claim_id": "C5", "source_ids": ["S1"] },
    { "label": "macOS 3- or 4-core", "value": 0.062, "claim_id": "C6", "source_ids": ["S1"] }
  ]
}
```

## Consequences

- Every report renders figures with no installed skill, no network and no script, in the
  report's own colours, light and dark, from one code path that tests can pin to the
  claim values.
- Class-only colouring needs `dr-chart__*` rules in `assets/report/report.css`, which
  today has only the `.dr-figure` slot; the implementation adds them. An OOTB SVG copied
  out of the report has no colours of its own.
- We own and maintain a small generator and validator (five kinds). Anything richer
  (scatter, stacked, sequence or fan-out diagrams) needs a new kind here or a skill.
- A skill-drawn diagram looks like that skill, not like the report, and is larger
  (archify ~200 KB per figure). The fallback keeps a broken or missing skill from
  breaking a report.
- The adapter depends on behaviour seen in one run of each skill: archify's `phases`
  workaround and fireworks' check/export split may change upstream. Pin the tested
  versions in the adapter and re-run the three probes when bumping them.
- The archify probe wrote an update cache at `~/Library/Caches/archify-skill` on the
  evaluating machine. The adapter turns the update check off; whether that also stops the
  cache write on `export-svg` is still to be confirmed.
- **The runner fact sheet is incomplete.**
  `plugins/deep-research/evals/local/quality-eval/github-actions-runners/fact-sheet.md`
  has only Linux rows. Two agents found Windows 2-core at $0.010/min and macOS 3- or 4-core
  at $0.062/min on the official page
  (https://docs.github.com/en/billing/reference/actions-runner-pricing, 2026-12-21). Add
  both rows before grading the eval's runner chart against the fact sheet.
