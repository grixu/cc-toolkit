# Codex wiring

Codex reads project config from `<checkout>/.codex/config.toml`, the file of the checkout the
session runs in: a worktree reads its own, not the main checkout's. Wire `<root>`, and the
current worktree too when the session runs in one. `codex mcp add` writes only to the global
config, so write the file directly.

## State

Read `<checkout>/.codex/config.toml` when it exists: the `[mcp_servers.zvec_grep]` table, its
`env`, and the zvec-grep section of `developer_instructions`.

Before writing, check whether git tracks the file: `git ls-files --error-unmatch
.codex/config.toml` in that checkout. A tracked file is the team's shared config. Ask whether to
add the server there anyway, which shows up in their diff, or to skip Codex.

## Write

Codex loads a project's `.codex/` only when the project is trusted. It asks on the first launch
in that directory; trusting the main checkout covers its worktrees. Tell the user to answer yes.
Leave `~/.codex/config.toml` untouched.

In `<checkout>/.codex/config.toml`, create the file when it is missing, and keep every other key
and table in it:

```toml
developer_instructions = '''
<the section from references/rules.md>
'''

[mcp_servers.zvec_grep]
command = "zg"
args = ["--server", "--stdio"]
omit_tools_from = ["deferred"]
default_tools_approval_mode = "approve"

[mcp_servers.zvec_grep.env]
ZVEC_GREP_EMBEDDING = "<model>"
ZVEC_GREP_DEVICE = "<device>"
ZG_INDEX_ARGS = "<--graph or empty>"
```

- `omit_tools_from = ["deferred"]` keeps the zvec-grep tools in Codex's initial tool list instead
  of behind tool search, like `alwaysLoad` in Claude Code.
- `default_tools_approval_mode = "approve"` lets the zvec-grep tools run without an approval
  prompt on every search; without it, `codex exec` refuses every call.
- `developer_instructions` is a top-level key, so it goes above the first `[table]` header.
  Codex has no local, uncommitted rules file, so this key carries the rules. When the file
  already has `developer_instructions`, replace only its zvec-grep section and keep the rest.
- A project's `developer_instructions` replaces the user's own in that project. When
  `grep -c '^developer_instructions' ~/.codex/config.toml` counts more than 0, say so and ask
  whether to write the rules anyway or to leave Codex without them. Codex then still has the
  server, but not the rule that builds go through the guard.

The server loads from the next Codex session on.

## Keep out of git

`.codex/config.toml`, unless git tracks it.

## Worktrees

Copy `.codex/config.toml` from the main checkout into the worktree, unless git tracks it.
