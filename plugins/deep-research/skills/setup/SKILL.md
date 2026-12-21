---
name: setup
description: "Set up deep-research for this repo: take the report's look from DESIGN.md, choose the search tools and fallback order, pick a diagram skill, and check the decision panel is usable. Writes .claude/deep-research.json. Safe to re-run. Invoke as /deep-research:setup."
disable-model-invocation: true
allowed-tools: AskUserQuestion Read Write ToolSearch Bash(node:*) Bash(git rev-parse:*) Bash(test:*) Bash(date:*) Bash(grep:*) Bash(find:*) Bash(command:*)
---

# setup — configure deep-research for this repo

Writes `.claude/deep-research.json` (and, when the repo has a design, `.claude/deep-research-tokens.css`) at the repository root. A run reads them at start; without them it uses the report's own look, the session's search tools and the built-in figure generator, and says in the report that setup was not run.

You detect and count; the user decides. Never pick a search tool, a diagram skill or a design mapping for them: every choice below is asked.

## 0. Find the repo and read the current config

Repository root: `git rev-parse --show-toplevel`. Not a git repo → use the working directory and say so. All paths below are relative to it.

Read `.claude/deep-research.json`.

- Missing → first run; go to step 1.
- Not valid JSON, or `version` is not `1` → say so, show what you could read, and treat it as a first run. Write a fresh file at the end; the old content is not migrated.
- Valid → show it as a short summary (design source, search tools in order, diagram skill, `written_at`), then ask with AskUserQuestion (multiSelect) which parts to redo: **Design**, **Search tools**, **Diagrams**, **Nothing**. Redo only those. Steps 1–3 are skipped for a part the user keeps; its section is copied unchanged into the new file. Step 4 always runs.

## 1. Design

Run, with the repository root as `--repo`:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/setup/extract-tokens.mjs" --repo "<root>" --out .claude/deep-research-tokens.css --json
```

It finds `DESIGN.md` (root, `docs/`, `design/`), reads the CSS token files it names (or its fenced `css` blocks) and maps them onto the report's `--dr-*` tokens by role. The JSON has `design`, `tokenFiles`, `theme`, `mapped`, `derived`, `fallbacks`, `warnings`, `notes` and a `report` text.

- **No `DESIGN.md`** (`design` is null), or nothing mapped: the report keeps its default look. Say so and go on; no CSS file is written. A repo that wants a custom look needs a `DESIGN.md` first.
- Otherwise show the mapping as a table: report token, the repo token it takes, and the `theme` (`light-only` means the report keeps its own dark colours under the repo's light ones). List the defaults that stayed and every warning. Type scale and spacing are never mapped: the report's layout is tuned to its own.
- Ask with AskUserQuestion: **Use this mapping** or **Keep the report defaults**. On the second, delete nothing, but record `override_css_path: null`.

The mapping is by name and role, so a surprising pairing is possible (an accent tint taken from a success background, for instance). The table is there so the user can catch it; if they want a token changed, say it is a one-line edit in `.claude/deep-research-tokens.css` and that a re-run overwrites it.

## 2. Search tools

Find what this session can search and fetch with:

- the tool list you already have: `WebSearch` and `WebFetch`;
- ToolSearch queries for MCP tools: `search web`, `fetch scrape page url`, `firecrawl`, `exa`, `tavily`, `context7`.

Group them by server into entries `{id, kind, search, fetch}`: `id` the server or tool family (`firecrawl`, `exa`, `tavily`, `websearch`), `kind` `"web"` or `"docs"` (context7 and other library-docs tools; they answer API questions, not open-web ones), `search` and `fetch` the exact tool names, `null` when a server has no such tool. Built-ins are `WebSearch` and `WebFetch`. No search tool at all → stop here and tell the user a run cannot work without one.

Ask with AskUserQuestion, in this order (a question holds 2–4 options, so group the rest under "Other" and ask for names):

1. **Which to use** (multiSelect): the detected entries.
2. **Which first**: single-select over the chosen ones. Recommend an open-web MCP search tool before `WebSearch`/`WebFetch`, and a `docs` tool last. With three or more chosen, ask again for the second; the rest keep the order they were listed in.

Fallback means: the next tool is tried when the first errors, is rate-limited or returns nothing.

## 3. Diagrams

Chart numbers and the comparison table are always drawn by the built-in generator, on the report's tokens. A diagram skill can draw **flow diagrams only**, and it keeps its own palette, so it does not follow dark mode or the repo's colours.

Detect installed candidates: `diagram-design`, `archify`, `fireworks-tech-graph`.

- Look in the skills listed in your context (a plugin prefix may precede the name), then run `find "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills" "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins" .claude/skills -maxdepth 6 -type d ( -name diagram-design -o -name archify -o -name fireworks-tech-graph )` (quote the parentheses for the shell).
- For each one found, check its runtime with `command -v`: `archify` needs `node`, `fireworks-tech-graph` needs `python3`, `diagram-design` runs as a skill (no CLI). A missing runtime goes in the option's description.

Ask with AskUserQuestion (single-select): each detected skill, plus **Built-in generator (no skill)**. Nothing detected → skip the question, record `null` and say the built-in generator will draw flows too. Do not install a skill.

## 4. Decision panel

The workflow checks claims through `mcp__deep-research__research_judge`. Check, report, and change nothing:

1. Is the tool listed? ToolSearch `select:mcp__deep-research__research_judge`. Not listed → say the plugin's mod is not loaded (restart the session after installing), and that a run without it falls back to its refuters.
2. Is it allowed? `grep -l "mcp__deep-research__research_judge" .claude/settings.json .claude/settings.local.json "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"` (stderr to /dev/null; the output is file names only). Not found in any → tell the user to add `mcp__deep-research__research_judge` to `permissions.allow` (or run `/permissions`), because without it the workflow pauses on a permission prompt in the middle of a run. Do not edit a settings file.
3. Are the keys present? One command each, so the name appears only inside the test: `test -n "$TYPESAFE_API_KEY" && echo set || echo unset`, the same for `GEMINI_DECISIONS_API_KEY` and `GEMINI_API_KEY`. Report set or unset, never a value. A key stored in the plugin's own config (`/plugin`) is invisible here, so "unset" is not proof it is missing. With neither backend keyed, the panel answers "none" and the run uses its refuters instead.

## 5. Write the config

Take `written_at` from `date -u +%Y-%m-%dT%H:%M:%SZ`. Write `.claude/deep-research.json` (Write tool, 2-space indent), with paths relative to the repo root:

```json
{
  "version": 1,
  "design": {
    "source": "docs/DESIGN.md",
    "tokens_css_paths": ["brand/tokens.css"],
    "override_css_path": ".claude/deep-research-tokens.css",
    "theme": "light-dark"
  },
  "search": {
    "tools": [
      { "id": "firecrawl", "kind": "web", "search": "mcp__firecrawl__firecrawl_search", "fetch": "mcp__firecrawl__firecrawl_scrape" }
    ]
  },
  "diagrams": { "skill": null },
  "written_at": "2026-12-21T10:00:00Z"
}
```

With no design: `"source": null`, `"tokens_css_paths": []`, `"override_css_path": null`, `"theme": null`. `search.tools` is the chosen order. `diagrams.skill` is a skill name or `null`.

Finish with a short summary: what was written, which defaults stayed, and the open items from step 4. Mention that both files are meant to be committed so the report looks the same for everyone on the repo, and leave the commit to the user.
