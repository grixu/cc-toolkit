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
   claude mcp add-json -s local zvec_grep '{"type":"stdio","command":"zg","args":["--server","--stdio"],"env":{"ZVEC_GREP_EMBEDDING":"<model>","ZVEC_GREP_DEVICE":"<device>","ZG_INDEX_ARGS":"<--graph or empty>"},"alwaysLoad":true}'
   ```

   When the server exists already, replace it with `claude mcp remove -s local zvec_grep` first.
   It loads from the next Claude Code session on.
2. **Rules**: add the section from `references/rules.md` to `<root>/CLAUDE.local.md`, or replace
   the existing one. Create the file when it is missing.

## Keep out of git

`CLAUDE.local.md`.

## Worktrees

The server applies in every worktree as it is. `CLAUDE.local.md` is a file of the main checkout,
so copy it into a worktree that should have the rules.
