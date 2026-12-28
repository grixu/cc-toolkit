# Changelog

All notable changes to the **jev-skill-suggestion** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-28

### Changed

- The status row shows whether the plugin works, how many skills it hides and roughly how many tokens that saves, instead of the last suggested skill.
- The transcript gets a line only when a key is set and the requests to the decision model fail: once per outage, and for slow answers from the third in a row.

### Removed

- The per-prompt log lines and the `logDecisions` option that turned them off.

## [0.2.0] - 2026-12-27

### Changed

- The Gemini backend asks `gemini-decision-2` instead of `gemini-decision-1`.
- The TypeSafe backend is pinned to `jev-1.16.0` instead of `jev-latest`, and Jev (TypeSafe and the Gateway) gets its own gate and `fits` wording: on the skill-choice eval's holdout it suggested the right skill more often than Jev 1.14 with fewer wrong ones.
- The gate and fits thresholds are set per backend from the skill-choice eval (Jev 0.08 / 0.91, Gemini Decision 2 0.63 / 0.76) instead of 0.3 / 0.3 for all.
- **Breaking:** API keys come only from environment variables: `TYPESAFE_API_KEY`; `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY`; and `AI_GATEWAY_API_KEY` for the Vercel AI Gateway. A key stored in a plugin option stops working; set the variable instead.
- **Breaking:** The `provider` option is renamed to `decision_backend`, and `typesafeBaseUrl` to `typesafe_endpoint`. Saved values of the old names are lost.

### Removed

- The `typesafeModel`, `gateThreshold` and `fitsThreshold` options: the thresholds hold only for the model and wording they were measured on.
- **Breaking:** The `typesafeApiKey`, `geminiApiKey` and `gatewayApiKey` options.

## [0.1.1] - 2026-12-09

### Fixed

- The README's Privacy section now says that, with no key set, the prompt and the skills' names and descriptions still go to Claude Code's own small model.

## [0.1.0] - 2026-11-24

### Added

- Ported from davila7/claude-code-templates `jev-skill-suggestion` 0.1.0 (MIT).
- Gemini Decision (`gemini-decision-1`) as a backend: `provider: gemini` and the `geminiApiKey` option; `auto` takes TypeSafe, then Gemini, then the Gateway.
- Keys fall back to `TYPESAFE_API_KEY` and `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY` in the environment, so none has to be passed with `--settings`.
