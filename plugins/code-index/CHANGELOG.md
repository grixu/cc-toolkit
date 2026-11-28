# Changelog

All notable changes to the **code-index** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-11-28

### Added

- `setup` skill: scans a repository, agrees exclusions, model, call graph and hosts with the user, wires the zvec-grep MCP server and usage rules into project-local files of each chosen host (Claude Code, Codex, oh-my-pi), and builds the index.
- Codex plugin manifest and a `$code-index:setup` adapter skill; the skill also runs under oh-my-pi.
- `scripts/scan.sh`: summarizes what a zvec-grep index would contain, lists generated-looking paths and text files with NUL bytes, and reports the machine's GPU device and zg's model and device defaults.
- `scripts/index-guard.sh`: excludes text files with NUL bytes, builds the index, and stops the build on the first GPU-to-CPU fallback, restarting it once when the cause is not an input file.
