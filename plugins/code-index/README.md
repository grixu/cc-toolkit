# code-index

code-index sets up [zvec-grep](https://github.com/zvec-ai/zvec-grep) semantic code search for one repository at a time, in Claude Code, Codex and oh-my-pi. It scans the repository, proposes what to leave out of the index (generated clients, rendered previews, fixtures, lockfiles), lets you pick the embedding model, whether to build a call graph and which hosts to wire, connects the zvec-grep MCP server to that project only, and builds the index on the GPU it finds: Metal on Apple Silicon, CUDA or Vulkan on Linux, the CPU otherwise.

zvec-grep 0.3 moves a GPU model to the CPU for the rest of the process after any failed embedding ([zvec-ai/zvec-grep#463](https://github.com/zvec-ai/zvec-grep/issues/463)), and a CPU build of a large repository takes hours instead of minutes. A guard script kills the build on the first fallback warning and shows the warning with the last files read. An interrupted first build keeps nothing, so when the cause is not an input file, the guard restarts the build from scratch once.

## Install

```
/plugin marketplace add grixu/cc-toolkit
/plugin install code-index@cc-toolkit
```

In Codex or oh-my-pi:

```
codex plugin marketplace add grixu/cc-toolkit
codex plugin add code-index@cc-toolkit

omp plugin marketplace add grixu/cc-toolkit
omp plugin install code-index@cc-toolkit
```

## Requirements

- zvec-grep 0.3 or later: `pnpm add -g @zvec/zvec-grep --allow-build=@zvec/zvec-grep`.
- For a GPU build: Apple Silicon (Metal), or Linux with `nvidia-smi` (CUDA) or `vulkaninfo` (Vulkan) on the `PATH`. Without one, the skill recommends `local/potion-code-16m-v2`, which builds on the CPU in minutes. Only Metal has been tested.
- Perl 5 (ships with macOS and most Linux distributions) for the scan and the NUL-byte check.

## Usage

Run it in the repository, or in any of its git worktrees:

```
/code-index:setup            # set up, or show the current setup
/code-index:setup rescan     # rescan and propose changed exclusions
/code-index:setup rebuild    # rebuild the index with the current setup
```

In Codex the skill is `$code-index:setup`, in oh-my-pi `/skill:setup`, with the same arguments.

The skill always configures the **main checkout**, because Claude Code keys local-scope MCP servers on its path and loads them in every worktree of the repository. Codex and oh-my-pi read config from the checkout they run in, so a setup started in a worktree wires that worktree too.

### What it writes

| Host | File | Content |
|---|---|---|
| all | `<repo>/.zgignore` | exclusions, gitignore syntax |
| all | `<repo>/.zvec-grep/` | the index |
| all | `<repo>/.git/info/exclude` | `.zgignore`, `.zvec-grep/` and the host files below, when `.gitignore` does not already cover them |
| Claude Code | `~/.claude.json` (local scope, this project) | the `zvec_grep` MCP server, with the model in `ZVEC_GREP_EMBEDDING`, the device in `ZVEC_GREP_DEVICE` and extra build options such as `--graph` in `ZG_INDEX_ARGS` |
| Claude Code | `<repo>/CLAUDE.local.md` | when to use search and the call graph, and the rule that builds go through the guard |
| Codex | `<repo>/.codex/config.toml` | the same server under `[mcp_servers.zvec_grep]`, and the rules in `developer_instructions` |
| oh-my-pi | `<repo>/.omp/mcp.json` | the same server |
| oh-my-pi | `<repo>/.omp/rules/code-index.md` | the rules, applied in every session |

Nothing goes into global config: no global `CLAUDE.md`, user-scope MCP server or `~/.codex/config.toml`. When a user-scope `zvec_grep` server exists in Claude Code, the skill offers to remove it. When git already tracks one of the host files, the skill asks before changing it.

The per-host details live in [`references/hosts/`](references/hosts/), and the rules text in [`references/rules.md`](references/rules.md).

### Codex and oh-my-pi

Any host can wire any other, so one setup from Claude Code can prepare the repository for all three.

- **Codex** loads `.codex/config.toml` only in a trusted project. Answer yes when Codex asks whether to trust the repository; trusting the main checkout covers its worktrees.
- **Codex** blocks Metal in its macOS `workspace-write` sandbox, along with writes to `.codex/` and `.git/`. The skill asks to run those commands outside the sandbox, and Codex shows each as an approval prompt. Codex does not report when the build ends, so the skill waits on it or gives you the command to run in your own terminal.
- **Codex** has no local rules file. The rules go into `developer_instructions`, which replaces your own global `developer_instructions` in this project; the skill asks first when you have one.
- **oh-my-pi** reads `.omp/` only from the directory the session starts in, so start it from the checkout's root.

### Models

The skill recommends zg's own default for new indexes: `ZVEC_GREP_EMBEDDING`, or the model set with `zg --config model set <model> --default`. When zg has none, it recommends no model.

| Model | Runs on | Notes |
|---|---|---|
| `local/embeddinggemma-300m` | GPU | multilingual; about 1 file/s on an Apple M4 Pro |
| `local/qwen3-embedding-0.6b` | GPU | better ranking, about 5 times slower to build |
| `local/potion-code-16m-v2` | CPU | English code only; minutes to build; weakest ranking |

### Call graph

With `--graph`, zvec-grep 0.3 adds `zvec_grep_callers` and `zvec_grep_callees` for TypeScript, JavaScript, Python, Rust, Go, Java, PHP, C and C++. It builds no edges inside `.vue` or `.svelte` files, so the usage rules tell the agent to grep those.

## Scripts

Both scripts run on their own too.

### `scripts/scan.sh <root>`

Lists what zvec-grep would scan (`.gitignore` and `.zgignore` applied) and prints totals, the heaviest directories and extensions, the largest files, generated-looking paths, text files with NUL bytes, the machine (OS, CPU, cores, memory, GPU device), and zg's model and device defaults. It reads only those defaults from `~/.zvec-grep/config.json`, never the provider keys stored there.

### `scripts/index-guard.sh <root> [zg --index options...]`

1. Appends text files with NUL bytes to `.zgignore`; llama.cpp cannot tokenize them.
2. Runs `zg --index <root> --mode direct --ignore-file .zgignore` with your options (the skill passes `--embedding` and `--device`; without `--device`, zg uses `ZVEC_GREP_DEVICE`, the device saved in an existing index, then the one configured for the model, and on macOS with none of them it builds llama.cpp models such as Gemma and Qwen on the CPU), logging to `$ZG_INDEX_LOG` or a file in `$TMPDIR`.
3. Kills the build, including an orphaned indexer process, on the first `falling back to CPU` warning. When the cause is not an input file, it restarts from scratch once (`ZG_INDEX_RETRIES` sets how many times).

Exit codes: zg's own when the build ends by itself, `2` for usage or a build already running for that root, `3` when the build fell back to the CPU and was stopped.

## Worktrees

Each worktree has its own index in `.zvec-grep/`. Copy it from the main checkout (on APFS, `cp -c -R` makes a clone that takes no extra disk space) and the next search only updates what changed. To build one in a worktree that has none, copy `.zgignore` from the main checkout, then run `index-guard.sh` with the model from the server's `ZVEC_GREP_EMBEDDING`, `--device` from `ZVEC_GREP_DEVICE` and the options from `ZG_INDEX_ARGS`. For Codex, copy `.codex/config.toml` as well, for oh-my-pi `.omp/mcp.json` and `.omp/rules/code-index.md`, and for the rules in Claude Code `CLAUDE.local.md`.
