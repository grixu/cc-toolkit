# Changelog

All notable changes to the **pr-proof** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.0] - 2026-12-27

### Changed

- `proof_signals` asks `gemini-decision-2` or `jev-1.16.0`, the models its cutoffs were measured on, whatever model the options name, and reads each backend with its own cutoffs, picked on 36 pull requests the owner labelled. Each model gets its own wording of the screen, flow and endpoint questions; Gemini's counts calls to external APIs and background workers as api proof, and pages the backend serves as screens. TypeSafe retires `jev-1.14.0`
- One backend answers each call: `decision_backend` `auto` asks Gemini when its key is set and TypeSafe when it is not or when Gemini fails. The result names a backend that failed before it in `failed`
- **Breaking:** API keys come only from environment variables: `TYPESAFE_API_KEY`, and `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY`. A key stored in a plugin option stops working; set the variable instead

### Removed

- `decision_backend` `both`, the backend question `prepare-proof` asked when both keys were set, the tool's `backend` argument, `comparison`, `~/.cache/pr-proof/compare.jsonl`, and the options `primary_backend` and `typesafe_model`
- **Breaking:** The `typesafe_api_key` and `gemini_api_key` options

## [0.6.0] - 2026-12-03

### Changed

- `walkthrough-video`: with no stack up, the validator checks the story, captions, coverage, pacing and the data plan without sweeping the code, and leaves only whether selectors, routes and toast texts exist to the recorder's dry run against the live app. A run on a small PR had spent 40% of its tokens on that static re-check
- `walkthrough-video`: one author subagent writes the requirements and, resumed after the confirmation gate, the scenario, so the code both read is read once; the scenario gives each route and selector its `file:line`. The relay is now four legs, five on a repository's first walkthrough
- `walkthrough-video`: the tool check and the repo profile run on Haiku, and run once more on Sonnet only when they report something they could not settle; the other legs keep the caller's model
- `screenshot-proof` takes and checks its shots in a Sonnet subagent, which returns one line per shot, and asks for approval from those lines and the files instead of reading the images into the session. A run that shot in the session had read seven full-size PNGs into a context that every later turn re-sent
- `terminal-proof` reviews its transcript in a foreground Sonnet subagent that answers yes or no on secrets and on the claim. A possible secret drops the transcript; a gap in the claim gets one re-capture and one more review, then drops it. A run had gone through three reviews, each in the background, and then asked the user
- Walkthrough legs read a file whole, or one large range, in a single call instead of many small slices
- `walkthrough-video`'s tool check names `brew install ffmpeg-full` on macOS when ffmpeg is missing or lacks libass, and the recorder puts its bin dir first on `PATH`. A missing tool goes to the user at the confirmation gate with its install command, which runs only on a yes

## [0.5.0] - 2026-11-17

### Added

- `walkthrough-video` keeps a repo profile in `~/.cache/walkthrough-video/<repo>/repo-profile.md`: a new leg writes it on the repository's first walkthrough (how the stack starts, login, toast and overlay selectors, shared services), using the project's own skills for a job wherever one exists, and the recorder corrects it after each good take
- Walkthrough videos open on a title card (the PR number and the change in plain words), so the poster a PR's player shows names the change
- `frames.sh` warns when the MP4 has other than one video stream or 30 fps, or is over 10 MB, GitHub's free-plan limit; the orchestrator offers a faster or lower-resolution re-render before attaching an oversized video
- The report lists the scenes with their times, and feedback can name a scene number, a player time or a caption's words; `frames.sh` writes `cues.txt` to map them

### Changed

- The scenario opens with the why, names every member of a set it announces, and changes screens only between ideas; the validator checks the story's order

## [0.4.1] - 2026-11-17

### Fixed

- `proof_signals`: `compare.jsonl` names the repository from the origin remote, as the proof manifest's path does, instead of the git toplevel's directory name, so in a worktree its entries match the manifest. Without an origin remote it falls back to the toplevel's name.
- The mod's description in `hooks/hooks.json` names both decision backends, TypeSafe Jev and Gemini Decision.
- `prepare-proof`: the plan step no longer says it asks nothing else before producing proof. The plan confirmation is the only question it asks besides the backend choice, and the skills it runs keep their own approval gates, such as `walkthrough-video`'s confirmation of derived requirements.
- README: `compare.jsonl`'s `base` is documented as the resolved ref, such as `origin/main`; `jq` is listed as a requirement for writing the manifest; `gh` 2.103 is required only when `walkthrough-video` runs on its own and attaches the video, not under `prepare-proof`'s `record-only` mode.

## [0.4.0] - 2026-11-16

### Added

- Option `video_speed` (`0.5x`, `1x`, `2x`, `3x`, `5x`) for `walkthrough-video`: the take is still recorded at the calm pace, now called `0.5x`, and the render plays it faster, so a new speed needs only a re-render
- Option `caption_density` (`normal`, `2x`, `4x`): captions hold up to 60, 120 or 240 characters, in type shrunk to cover the same area (40, 28, 20 px)

### Changed

- Walkthrough videos render at `1x` by default, twice as fast as before; set `video_speed` to `0.5x` for the old pace
- Shorter description in `plugin.json` and the marketplace listing, at most two sentences

## [0.3.1] - 2026-11-16

### Fixed
- `proof_signals` takes an optional `repo`, the working tree to judge, and `prepare-proof` always passes it, so a branch in a git worktree outside the session's directory is no longer judged against the session's checkout and reported as `no changes between origin/main and HEAD`; that message now names the checkout it read

## [0.3.0] - 2026-11-13

### Added

- Gemini Decision (`gemini-decision-1`) as a second backend for `proof_signals`, beside TypeSafe Jev. New options `gemini_api_key` (falls back to `GEMINI_DECISIONS_API_KEY`, then `GEMINI_API_KEY`), `decision_backend` (`auto`, `typesafe`, `gemini`, `both`) and `primary_backend`. With both keys and `auto`, `prepare-proof` asks which to use; `both` runs them side by side, shows each backend's signal in the plan, counts a disagreement as uncertain and logs each pair to `~/.cache/pr-proof/compare.jsonl`.

### Changed

- Requires Claude Code v2.1.271 or later, for the fixed-choice options.

## [0.2.1] - 2026-11-12

### Fixed

- `proof_signals`: runs git in the repository even after the session changed into a directory outside it, such as the scratchpad, falling back to the directory the session started in; such a session no longer gets `Proof signals unavailable: base branch "main" not found locally or on origin`, and a session outside any repository is told so.

## [0.2.0] - 2026-11-12

### Added

- `prepare-proof` skill: judges which proof a branch's change needs (video, screenshots, terminal, API, or none), confirms the plan once, brings up the app's stack, runs the executors in order and records the result in the branch's proof manifest, `~/.cache/pr-proof/<repo>/<branch>/manifest.json`, which dev-kit's `pr-open` reads.
- `screenshot-proof` skill: screenshots the changed screens at the project's breakpoints, or `screenshot_widths`, from a running app; each shot needs the user's approval, and "before" shots come from a base stack on request.
- `terminal-proof` skill: captures a masked, reviewed transcript of a CLI command's output (`terminal`) or of HTTP requests and responses (`api`). Test-runner output does not count as proof.
- `mcp__pr-proof__proof_signals` tool: asks the TypeSafe Jev model which proof kinds a branch's change needs and whether it changes behaviour at all. It is registered only when a TypeSafe API key is set; with no key, nothing leaves the machine.
- Options `typesafe_api_key` (falls back to `TYPESAFE_API_KEY`), `typesafe_endpoint`, `typesafe_model` and `screenshot_widths`.
- `walkthrough-video` takes `record-only`: it reports the accepted MP4's path and files to `prepare-proof` instead of copying it to `~/Downloads` and attaching it to the pull request, and it uses the caller's stack.

## [0.1.0] - 2026-11-02

### Added

- `walkthrough-video` skill: records a narrated walkthrough video of a feature or a pull request's change with playwright-recast, from its spec or from requirements reconstructed out of the code, and attaches it to the pull request once the user accepts it.
