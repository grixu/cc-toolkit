# Deep Research

Deep Research is under development. It has no installable commands or workflows yet and is separate from Claude Code's built-in `/deep-research`.

## Reference material

Keep captures from other research tools under `evals/local/<source>/<topic>/`. For example, `evals/local/claude-code/github-actions-runners/` holds the expanded command prompt, saved workflow script and arguments, agent prompts, report, and raw workflow result from Claude Code. These files are not plugin components or Git-tracked fixtures.

From the repository root, run `pnpm eval:data pull deep-research` to fetch the R2 archive pinned in [`evals/eval-data.json`](evals/eval-data.json). `pnpm eval:data push deep-research` uploads and repins only the paths listed in that file.
