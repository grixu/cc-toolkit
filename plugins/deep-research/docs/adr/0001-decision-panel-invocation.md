# The workflow reaches the decision panel through a thin agent that holds only the `research_judge` tool

Status: proposed (spike result, step 0 of the deep-research plan)

## Context

The plan puts claim sizing and scoring in a decision panel: a mod tool `research_judge`, registered in
`hooks/register.ts` with `$.tool.register` and exposed to Claude as `mcp__deep-research__research_judge`.
The research pipeline is a Dynamic Workflow script (`workflows/deep-research.js`). Three questions
decide how the two meet:

- **(a)** Can an `agent()` spawned inside a workflow call a mod-registered tool, and does `agent()` need a tool list?
- **(b)** Can the workflow script call tools itself, without an agent?
- **(c)** Does a plugin get a persistent data directory for per-repo and global settings, and how do `userConfig` values reach skills, mods and the workflow?

## Decision

**(a) Yes, and `agent()` has no tool option.** Its options are `label`, `phase`, `schema`, `model`,
`effort`, `isolation`, `agentType`. A subagent's tools come from its agent type: the default workflow
subagent reaches every session MCP tool, including mod tools, by loading it with
`ToolSearch select:<name>` first; a custom `agentType` gets the tools in its `tools:` frontmatter, MCP
names included, and calls them with no ToolSearch hop in the recorded runs.

**(b) No.** The script body sees only `agent()`, `pipeline()`, `parallel()`, `phase()`, `log()`,
`workflow()`, `args` and `budget`, with no filesystem, Node or tool API. A tool call needs an agent.

**Route for `research_judge`:** a plugin agent `agents/judge-caller.md` with `model: haiku` and
`tools: mcp__deep-research__research_judge`, no other tool. The workflow calls it as
`agent(prompt, { agentType: 'deep-research:judge-caller', model: 'haiku', effort: 'low', schema: JUDGE_RESULT, label, phase })`.
The prompt carries the tool input as JSON and says: call the tool once with exactly this input, return
its result. The `schema` makes the agent hand back the verdict as an object. The agent is a courier: it
does no judging, so the panel's verdict, not an LLM's, decides size and claim scores. The fallback, if
the frontmatter route fails, is the default subagent with the prompt line "load
`mcp__deep-research__research_judge` with ToolSearch `select:` first", which the spike below proved.

**(c) Data and config:**

- `${CLAUDE_PLUGIN_DATA}` is `~/.claude/plugins/data/<id>/`, created on first reference, kept across
  plugin updates, deleted when the last installation is uninstalled. It is the home for **global**
  settings. **Per-repo** settings stay in `.claude/deep-research.json` under `${CLAUDE_PROJECT_DIR}`,
  as the plan has it.
- A **mod** reads the data directory from `await $.process.hookEnv()` → `CLAUDE_PLUGIN_DATA` (precedent:
  `plugins/collegium/hooks/config.ts`) and gets `userConfig` as `register(on, options)`, defaults
  filled in. Sensitive values arrive in `options` too (pr-proof reads `options.typesafe_api_key`, then
  falls back to `$.env.get`).
- A **skill** gets `${CLAUDE_PLUGIN_DATA}`, `${CLAUDE_PLUGIN_ROOT}` and `${user_config.KEY}`
  substituted inline in its Markdown body; `user_config` only for non-sensitive values (a sensitive one
  becomes a placeholder). These variables are not in the environment of Bash commands.
- A **workflow script** gets none of that: the docs' table of where variables resolve lists skill,
  command and agent content, hooks, MCP and LSP servers, not workflows, and the script has no env. The
  skill reads the settings and passes them in `args`. The workflow never sees API keys and does not
  need them: the mod holds them.

## Consequences

- The workflow cannot call the panel inline. Each panel call costs one haiku turn plus the tool call,
  and the courier copies the input into the tool call, so a large `items[]` is paid for in tokens and
  can be mangled. Keep the input compact (ids and short excerpts), have the tool echo the item ids in
  its result, and have the script compare them with what it sent. A mismatch is retried once, then the
  claim is marked unscored, never guessed.
- The workflow needs `mcp__deep-research__research_judge` in the user's allow rules, or the run pauses
  on a permission prompt (workflow docs: subagents use the session's permission rules, "add the tools
  the agents need to your allow rules"). `setup` or the skill's first step should say so.
- If `research_judge` is registered only when a key is set (pr-proof's `session.start` pattern), the
  skill must check the tool is listed before it starts the workflow and tell the user what is missing;
  the workflow must not discover it mid-run.
- Per-run settings reach the workflow through `args`, so a run's `args` are the record of the settings it used.
- Not tested here: that a `haiku` courier copies a large payload faithfully, and that a plugin-defined
  agent's `tools:` entry resolves for the plugin's own mod tool (the evidence below is another plugin's
  mod tool). Step 2 or 3 should make one real call before the design leans on it. No `claude -p` or
  live workflow was run for this ADR; everything here is docs, repo code and past transcripts.

## Considered options

- **Default subagent plus ToolSearch** — works (spike), but the agent can also browse, write and run
  Bash, and it spends a ToolSearch turn on every call. Kept as the fallback.
- **The skill calls `research_judge` between workflow stages** — a workflow cannot take input mid-run, so
  this would split one pipeline into several workflows and lose the loop's state. Rejected.
- **Do the judging in the workflow with an LLM** — rejected by the plan: the panel exists so size and
  claim scores are not an LLM's call.

## Evidence

Docs, fetched with firecrawl on 2026-12-21 (copies in
`/private/tmp/claude-501/s/028253730125/scratchpad/step0/`):

- Workflows: <https://code.claude.com/docs/en/workflows.md> — `agent()`, `pipeline()`, `parallel()`,
  `phase()`, `log()` and `args` are the script's calls; subagents use the session's permission rules;
  the prompt-cache section lists "model, effort level, agent type, tools, output schema" as agent
  properties (no per-call tool option); plugin workflows live in `workflows/`.
- The `workflow-authoring` skill (script API reference): lists the `agent()` options above, "Workflow
  agents can reach all session-connected MCP tools via ToolSearch", and "No filesystem or Node.js API access".
- Mods API: <https://code.claude.com/docs/en/plugins/mods/api.md> — `$.tool.register` exposes the tool as
  `mcp__<plugin>__<name>`; calls are handled by a `tool.call` hook.
- Mods reference: <https://code.claude.com/docs/en/plugins/mods/reference.md> — `register(on, options)`;
  `options` holds the `userConfig` values with defaults.
- Components <https://code.claude.com/docs/en/plugins/components.md> and manifest
  <https://code.claude.com/docs/en/plugins/manifest-reference.md> — `${CLAUDE_PLUGIN_DATA}`, the table of
  where each variable resolves, `${user_config.KEY}` rules, `CLAUDE_PLUGIN_OPTION_<KEY>` for hook processes.

Repo examples (read in this worktree):

- `plugins/pr-proof/hooks/register.ts`, `plugins/pr-proof/hooks/providers/index.ts` — registration at
  `session.start` only when a key exists; keys from `options`, then `$.env`.
- `plugins/collegium/hooks/config.ts` — `CLAUDE_PLUGIN_DATA` through `$.process.hookEnv()`.
- `plugins/code-review/agents/scanner.md` — frontmatter
  `tools: …, mcp__collegium__collegium_run, mcp__collegium__collegium_result`.
- `plugins/fd3/workflows/implement-run.js` — `agent()` calls use `agentType`, `label`, `phase`, `schema`,
  `model`, `effort`; no tool list.

Transcripts under `/Users/mateusz/.ccs/instances/personal/projects/` (workflow agents are stored in
`<session>/subagents/workflows/wf_*/agent-*.jsonl`; 5,341 such files were scanned for `mcp__` tool calls):

- Clean spike, default `agent()` calling a mod tool: session
  `-private-tmp-claude-501--Users-mateusz-grixu-cc-toolkit-collegium-f3b056c1-0ca5-4c1a-a288-37fb757fd610-scratchpad-spike-subagent/30efba59-0430-4d43-a448-0a029f5863f1`,
  workflow `wf_87d8b5dc-5e0`, `agent-a0db897d699a26e46.jsonl`. The agent ran
  `ToolSearch select:mcp__modprobe__echo_probe`, then called the tool; result
  `ECHO_PROBE_OK marker=7f3a calls=1 agentId=a0db897d699a26e46`. `modprobe` is a plugin whose tools come
  from `$.tool.register` (its MCP instruction line says so). The parent session closed with "the spike
  answer is yes". The script passed no tool option.
- Custom agent type with the MCP tool in its frontmatter: 25 workflow agents of type
  `code-review:scanner` called `mcp__collegium__collegium_run` and `_result`, 24 of them with no ToolSearch
  call, e.g. `-Users-mateusz-vsf-console-monorepo-machine-users/6e75e9de-b914-43f0-872e-d55bd7f77bf8/subagents/workflows/wf_a701781d-13a/agent-a352dc940045eaf7f.jsonl`
  (the call returned `is_error: false`; its result body is empty in the transcript, so only that the
  call ran without error is evidenced).
- Another mod tool from default workflow subagents: 72 agents called `mcp__code-review__change_types`, e.g.
  `-Users-mateusz-bizwave-calendar-api-feat-slot-host/d4832d15-3aba-4003-bbec-012f9835b75e/subagents/workflows/wf_e9842785-e37/agent-af9b8787a7af44d92.jsonl`.
  Caveat: those agents ran the `cr-prepare` skill, whose `allowedTools` lists the tool, so this shows
  the tool is callable from a workflow agent, not that no grant is needed.
