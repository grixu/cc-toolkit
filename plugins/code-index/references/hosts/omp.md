# oh-my-pi (omp) wiring

omp reads project config from `.omp/` in the directory the session starts in, and a worktree
counts as its own project. Wire `<root>`, and the current worktree too when the session runs in
one. Tell the user that omp sees the setup only when started from a checkout's root.

## State

Read `<checkout>/.omp/mcp.json` (the `zvec_grep` entry under `mcpServers`) and the zvec-grep
section of `<checkout>/.omp/RULES.md` when they exist.

Before writing, check whether git tracks either file: `git ls-files --error-unmatch <path>` in
that checkout. Ask before changing a tracked one, which shows up in the team's diff. For a
tracked `RULES.md`, offer `.omp/rules/code-index.md` instead, with the frontmatter
`alwaysApply: true`: it loads only while git does not ignore it, so it stays untracked and
shows in `git status`.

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

2. **Rules**: add the section from `references/rules.md` to `<checkout>/.omp/RULES.md`, or
   replace the existing one. Create the file when it is missing. omp applies `RULES.md` to every
   request. After the section's first bullet, add:

   ```markdown
   - In omp, run that search before `find`, which scans live files without the index: `await tool.mcp__zvec_grep_search({ root, query })` in `eval`.
   ```

   omp's own prompt sends a search by meaning to `find` first, and it calls MCP tools only from
   `eval` cells. In tests, omp's default model used `find` or `grep` in all 6 runs without this line, and in 5 of 8
   with it. On a 1,136-file repository with the line, it searched the index first in 2 of 12
   runs, and GPT-5.3 Codex in 4 of 6.

   Not `.omp/AGENTS.md`: omp keeps one context file per directory level, so an `.omp/AGENTS.md`
   can shadow the repository's own `AGENTS.md` or `CLAUDE.md`. Not `.omp/rules/*.md` either:
   omp 18.2 skips rule files that git ignores, and this file is kept out of git.

The server loads from the next omp session on, or after `/mcp reload` in a running one.

## Keep out of git

`.omp/mcp.json` and `.omp/RULES.md`, unless git tracks them.

## Worktrees

Copy both files from the main checkout into the worktree, keeping their paths.
