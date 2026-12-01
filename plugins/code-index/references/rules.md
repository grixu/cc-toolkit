# zvec-grep usage rules

The one text every host gets, in the place its `references/hosts/<host>.md` names. Drop the graph
bullet when the graph is off, and the `.vue` / `.svelte` sentence when the repository has neither.

```markdown
## Code exploration (zvec-grep)

- This checkout has a zvec-grep index. For questions whose wording or location is unknown, use `zvec_grep_search` with `root` set to this checkout; for exact names, grep.
- For "who calls X" or "what does X call", use `zvec_grep_callers` / `zvec_grep_callees`. Empty results are inconclusive, so confirm with a grep of the name before concluding something is unused. The graph has no edges inside `.vue` and `.svelte` files; grep those.
- Building, rebuilding or dropping the index needs my go-ahead. Run builds through the code-index plugin's `index-guard.sh`, never a bare `zg --index`, so a GPU-to-CPU fallback stops the build.
```
