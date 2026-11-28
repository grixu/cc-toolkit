# oh-my-pi (omp) wiring

omp reads project config from `.omp/` in the directory the session starts in, and a worktree
counts as its own project. Wire `<root>`, and the current worktree too when the session runs in
one. Tell the user that omp sees the setup only when started from a checkout's root.

## State

Read `<checkout>/.omp/mcp.json` (the `zvec_grep` entry under `mcpServers`) and
`<checkout>/.omp/rules/code-index.md` when they exist.

Before writing, check whether git tracks either file: `git ls-files --error-unmatch <path>` in
that checkout. Ask before changing a tracked one, which shows up in the team's diff.

## Write

1. **MCP server**: in `<checkout>/.omp/mcp.json`, add or replace the `zvec_grep` entry and keep
   the other servers. Create the file when it is missing.

   ```json
   {
     "mcpServers": {
       "zvec_grep": {
         "command": "zg",
         "args": ["--server", "--stdio"],
         "env": {
           "ZVEC_GREP_EMBEDDING": "<model>",
           "ZVEC_GREP_DEVICE": "<device>",
           "ZG_INDEX_ARGS": "<--graph or empty>"
         }
       }
     }
   }
   ```

2. **Rules**: write `<checkout>/.omp/rules/code-index.md`, the section from `references/rules.md`
   under this frontmatter:

   ```markdown
   ---
   description: When to use zvec-grep search and the call graph, and how index builds run
   alwaysApply: true
   ---
   ```

   A rule, not `.omp/AGENTS.md`: omp keeps one context file per directory level, so an
   `.omp/AGENTS.md` can shadow the repository's own `AGENTS.md` or `CLAUDE.md`. Keep the file
   name: omp 18.2 dropped the same rule saved as `zvec-grep.md`, a name another source shadows.

The server loads from the next omp session on, or after `/mcp reload` in a running one.

## Keep out of git

`.omp/mcp.json` and `.omp/rules/code-index.md`, unless git tracks them.

## Worktrees

Copy both files from the main checkout into the worktree, keeping their paths.
