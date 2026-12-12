# Changelog

All notable changes to the **test-writing** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-12

### Added

- The `test-writing` skill: one set of rules for planning, writing and refactoring automated tests in any language and runner, with a file for each kind of test (unit with property-based tests, integration, queue consumers and jobs, contract, end-to-end, scenarios, refactoring) and the cases each test type must cover.
- A mod that tells Claude to load the skill when a prompt is about tests, and refuses the first edit of a test file in a session or subagent until it has.
- A `claude plugin eval` suite that compares runs with and without the plugin.
