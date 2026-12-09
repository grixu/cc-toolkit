# zvec-grep usage rules

The one text every host gets, in the place its `references/hosts/<host>.md` names. Drop the graph
bullet when the graph is off, and the `.vue` / `.svelte` sentence when the repository has neither.

```markdown
## Code exploration (zvec-grep)

- This checkout has a zvec-grep index. When exploring code (finding where something lives, how a flow works, what touches a feature), start with `zvec_grep_search`, then grep the exact names it surfaces. Grep first only when you already know the exact string to find.
- Always set `root` to this checkout. Never pass another repository or a directory that is not a checkout: zg then tries to set up a new index there and the call hangs.
- For "who calls X" or "what does X call", `zvec_grep_callers` / `zvec_grep_callees` can help, but they often miss calls made through dependency injection or dynamic dispatch. Treat an empty result as unknown and grep the name. The graph has no edges inside `.vue` and `.svelte` files; grep those.
- Building, rebuilding or dropping the index needs my go-ahead. Run builds through the code-index plugin's `index-guard.sh`, never a bare `zg --index`, so a GPU-to-CPU fallback stops the build.
```
