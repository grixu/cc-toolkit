# Changelog

All notable changes to the **collegium** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-11-29

### Added

- oh-my-pi (`omp`) harness: runs any model of the providers you are logged in to in omp, such as
  MiniMax M3.1-Flash, GLM-5.4 or GPT-6.2, behind its own `omp` switch in `/plugin configure`.
  Read-only runs get only read tools and are told so, ending `blocked` when the task needs a
  change; write runs have no sandbox.
- Without `--model`, an omp run chooses among the providers named under `harnesses.omp.palettes`,
  their tier-mapped models competing together.
- `/collegium:config` configures omp: picks providers, then tiers and exclusions across them.

### Changed

- Every harness now starts with an empty stdin.
- Notes and messages name the agent instead of always saying Codex.

## [0.1.0] - 2026-11-20

### Added

- Initial release
