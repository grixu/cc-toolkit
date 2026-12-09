# Claude Code wiring

Claude Code keys local-scope MCP servers on the main checkout's path and loads them in every
worktree of the repository, so everything here goes into `<root>`.

## State

Run `claude mcp get zvec_grep` in `<root>`: it reports the scope and the env. When it reports the
server at **user** scope, say so: it loads in every project, which this setup replaces. Offer to
remove it (`claude mcp remove -s user zvec_grep`) and do so only on a yes.

The rules are the zvec-grep section of `<root>/CLAUDE.local.md`.

## Write

1. **MCP server**, from `<root>`:

   ```bash
   claude mcp add-json -s local zvec_grep '{"type":"stdio","command":"zg","args":["--server","--stdio"],"env":{"ZVEC_GREP_EMBEDDING":"<model>","ZVEC_GREP_DEVICE":"<device>","ZG_INDEX_ARGS":"<--graph or empty>"},"alwaysLoad":true,"timeout":120000}'
   ```

   `timeout` ends a call after 2 minutes; without it, a search on a root with no index tries to set
   one up and blocks the session for 30 minutes. When the server exists already, replace it with `claude mcp remove -s local zvec_grep` first.
   It loads from the next Claude Code session on.
2. **Rules**: add the section from `references/rules.md` to `<root>/CLAUDE.local.md`, or replace
   the existing one. Create the file when it is missing.

   Before creating it, look for an `AGENTS.md` in `<root>` with no `CLAUDE.md`, `.claude/CLAUDE.md`
   or `CLAUDE.local.md` in `<root>` or a directory above it; the user's own `~/.claude/CLAUDE.md`
   does not count. Under the default **Project instructions** value, `claude-md-or-agents-md`, a
   new `CLAUDE.local.md` makes Claude Code stop reading that `AGENTS.md`. Say so, then ask which
   to do:
   - **Write it**, and the user sets **Project instructions** to `claude-md-and-agents-md` in
     `/config`. That setting is user-wide, read only from `~/.claude/settings.json`, so leave the
     change to the user.
   - **Skip the rules**: Claude Code gets the MCP server without the usage rules.

## Keep out of git

`CLAUDE.local.md`.

## Worktrees

The server applies in every worktree as it is. `CLAUDE.local.md` is a file of the main checkout,
so copy it into a worktree that should have the rules.
