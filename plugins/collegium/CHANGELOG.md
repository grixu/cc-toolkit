# Changelog

All notable changes to the **collegium** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-27

### Changed

- The model and effort choice asks `jev-1.16.0` or `gemini-decision-2`, each in its own wording. Carrying out an
  approved plan, bounded research and reviewing a whole change against a rule table are now described as medium-tier
  work. Gemini mostly follows that; Jev, which used to send almost every task to the high tier, still picks high for
  many of them.
- `decision.backend` `auto` asks Gemini first instead of TypeSafe when both keys are set: on a 26-task check Gemini
  picked the labelled tier 17 times, Jev 12 to 15. The set is small, so the margin is thin.

## [0.2.0] - 2026-11-29

### Added

- oh-my-pi (`omp`) harness: runs any model of the providers you are logged in to in omp, such as
  MiniMax M3.1-Flash, GLM-5.4 or GPT-6.2, behind its own `omp` switch in `/plugin configure`.
  Read-only runs get only read tools and are told so, ending `blocked` when the task needs a
  change; write runs have no sandbox.
- Without `--model`, an omp run chooses among the providers named under `harnesses.omp.palettes`,
  their tier-mapped models competing together. When no decision gives a usable model, omp takes the
  medium-tier model, else the first candidate, instead of its own default.
- `/collegium:config` configures omp: picks providers, then tiers and exclusions across them.

### Changed

- Every harness now starts with an empty stdin.
- Notes and messages name the agent instead of always saying Codex.
- When Claude Haiku picks a valid model with an effort it lacks, the model is kept and only the
  effort is left to the harness's default, on Codex too; before, both were left to the default.

## [0.1.0] - 2026-11-20

### Added

- Initial release
