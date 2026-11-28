# Running the setup skill under oh-my-pi (omp)

The skill body is written for Claude Code. Follow it as written, with these substitutions:

- **`${CLAUDE_PLUGIN_ROOT}`**: omp leaves it unexpanded. The plugin root is two directories above
  the skill directory that omp names in `[Skill directory: …]`. Use its absolute path in every
  command and path.
- **`$ARGUMENTS`**: the text after `User:` at the end of the skill message, or nothing when that
  line is missing.
- **AskUserQuestion**: the `ask` tool, one question per agreed item, with `multi` for the hosts.
  When `ask` fails because the session is headless, stop after the proposal and print it.
- **`run_in_background`**: run the guard with the bash tool's `async: true`. omp delivers its
  result when it ends, so end the turn after reporting the log path.
- **This host's wiring**: `references/hosts/omp.md`.
