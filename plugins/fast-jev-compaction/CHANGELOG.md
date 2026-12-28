# Changelog

All notable changes to the **fast-jev-compaction** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-28

### Changed

- Each compaction shows one short toast instead of a toast and a log line with internal numbers.
- Failing requests are logged once until a compaction succeeds again.
- When `decision_backend` forces a backend with no key and the other one has a key, one transcript line names the missing variable.

### Removed

- The `decisions:` log lines.

### Fixed

- Without an API key, the plugin no longer asks for a compaction at `compactAtPercent`, which only made Claude Code's own summary run earlier.

## [0.2.0] - 2026-12-27

### Changed

- Jev is pinned to `jev-1.16.0` and Gemini Decision to `gemini-decision-2`; each backend asks its own wording of one question, whether the output belongs to work still in progress, and has its own measured cutoffs. Tool calls are no longer dropped, only their outputs cut. Jev is asked twice per compaction and its answers averaged.
- **Breaking:** API keys come only from environment variables: `TYPESAFE_API_KEY`, and `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY`. A key stored in a plugin option stops working; set the variable instead. `env.TYPESAFE_API_KEY` in Claude Code's `settings.json` is still read.
- **Breaking:** The `backend` option is renamed to `decision_backend`. A saved `backend` value is lost.
- `auto` asks TypeSafe first, then Gemini: Jev's pass at a matched share of unused output holds, while Gemini's holds only at cutoffs at or below 0.21. Gemini dropped fewer needed outputs on the untouched check (70.2% against 75.9%) and needs one request where Jev needs two.

### Removed

- The `keepThreshold` and `model` options: the cutoffs are measured per model and do not carry over.
- **Breaking:** The `apiKey` and `geminiApiKey` options.

## [0.1.0] - 2026-11-24

### Added

- Ported from tamaratran/fast-jev-compaction 0.3.0 (MIT), as a Claude Code plugin only: the npm library entry points and the demo are not included.
- Gemini Decision (`gemini-decision-1`) as a backend: the `backend` and `geminiApiKey` options; `auto` takes TypeSafe, then Gemini.
- The Gemini key falls back to `GEMINI_DECISIONS_API_KEY`, then `GEMINI_API_KEY`; the TypeSafe key to `TYPESAFE_API_KEY`, as before.
