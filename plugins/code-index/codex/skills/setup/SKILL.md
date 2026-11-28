---
name: setup
description: >-
  Sets up zvec-grep semantic code search for the current repository in Codex, Claude Code and
  oh-my-pi. Scans the repository, agrees exclusions, the embedding model, the call graph and the
  hosts with the user, registers the zvec-grep MCP server and usage rules for this project only,
  and builds the index, stopping the build if it falls back from the GPU to the CPU.
---

# setup

This file is the Codex entry point. The skill itself is the Claude Code body, which you follow
under the host mapping.

1. Find the plugin root, the directory that contains `.codex-plugin/`. This file is
   `<root>/codex/skills/setup/SKILL.md`, so the root is three directories above it. Use its
   absolute path everywhere below.
2. Read `<root>/codex/host.md` completely, in a command of its own.
3. Read `<root>/skills/setup/SKILL.md` completely and follow it under that mapping. Its
   `$ARGUMENTS` is the text written after this skill's mention.
