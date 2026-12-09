# Changelog

All notable changes to the **code-index** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-12-09

### Changed

- Usage rules: start code exploration with `zvec_grep_search` instead of keeping it for questions whose wording is unknown, never pass a `root` other than the current checkout, and treat an empty `callers` / `callees` result as unknown.
- Claude Code: the `zvec_grep` server gets `"timeout": 120000`, so a search on a root without an index fails after 2 minutes instead of hanging for 30.

## [0.1.0] - 2026-11-28

### Added

- `setup` skill: scans a repository, agrees exclusions, model, call graph and hosts with the user, wires the zvec-grep MCP server and usage rules into project-local files of each chosen host (Claude Code, Codex, oh-my-pi), and builds the index.
- Codex plugin manifest and a `$code-index:setup` adapter skill; the skill also runs under oh-my-pi.
- `scripts/scan.sh`: summarizes what a zvec-grep index would contain, lists generated-looking paths and text files with NUL bytes, and reports the machine's GPU device and zg's model and device defaults.
- `scripts/index-guard.sh`: excludes text files with NUL bytes, builds the index, and stops the build on the first GPU-to-CPU fallback, restarting it once when the cause is not an input file.
