---
name: dismissals
description: >-
  Lists the review findings this project dismissed, with who dismissed each one, why, and whether it
  still counts, then renews or deletes the ones you pick. Deletes only on a yes.
---

# dismissals

This file is the Codex entry point. The command itself is the Claude Code body, which you follow
under the host mapping.

1. Find the plugin root, the directory that contains `.codex-plugin/`. This file is
   `<root>/codex/skills/dismissals/SKILL.md`, so the root is three directories above it. Use its
   absolute path everywhere below.
2. Read `<root>/codex/host.md` completely, in a command of its own.
3. Read `<root>/commands/dismissals.md` completely and follow it. Its `$ARGUMENTS` is the text written after
   this skill's mention, verbatim.
