# Running the code-index setup skill under Codex

The setup skill's body, `<root>/skills/setup/SKILL.md`, is written for Claude Code. Follow it as
written. Where it names a Claude Code mechanism, use the Codex mechanism this file maps it to.
If the body names a mechanism this file does not map, keep its intent and name the substitute in
your final message.

## Plugin root and arguments

- **Plugin root**: the directory that contains `.codex-plugin/`, three directories above
  `<root>/codex/skills/setup/SKILL.md`. Use the absolute path.
- **`${CLAUDE_PLUGIN_ROOT}`**: replace every occurrence with that root. `references/…` paths in
  the body are relative to it too.
- **`$ARGUMENTS`**: the text written after `$code-index:setup`, verbatim, or nothing.
- **This host's wiring**: `<root>/references/hosts/codex.md`.

## Tools

- **`Read`**: `nl -ba <file> | sed -n '1,400p'`, then the next range until the last line. Shell
  output past about 10k tokens loses its middle, so read one file per command.
- **`Grep`**: `rg -n <pattern> <path>`. **`Glob`**: `rg --files -g '<glob>' <dir>`.
- **`Write`** and **`Edit`**: `apply_patch`, `*** Add File:` for a new file and `*** Update File:`
  for an existing one. To rewrite a file, use one Update hunk; `apply_patch` rejects a patch
  that deletes and adds the same path.
- **`Bash`**: the shell tool, limited to the commands in the body's `allowed-tools` and the read
  and search commands above.

## Sandbox

`workspace-write` blocks four things this skill needs:

- the GPU: on macOS the sandbox denies Metal, so a GPU build in it fails; an escalated build
  sees the GPU;
- `.codex/`: protected read-only even inside the workspace;
- `.git/`: read-only, so appending to `<git-common-dir>/info/exclude` fails;
- `~/.claude.json`: outside the writable root, so `claude mcp add-json` and `claude mcp remove`
  fail.

Run each of these commands with sandbox escalation, which Codex puts to the user as an approval
prompt. A refused escalation leaves that step undone: report it with the command, so the user can
run it, and go on with the rest. Never get past the sandbox any other way. Writes to
`.codex/config.toml` that `apply_patch` cannot make go through an escalated shell command, and
the user's approval names the file.

## Questions (`AskUserQuestion`)

- Ask in one chat message: number each item of the proposal, list its options under it, mark the
  recommended one, and say that the hosts take several numbers. End the turn on that message and
  map the reply to the options.
- Use `request_user_input` instead only for a single-select question with at most three options,
  when it is in your tools. Once it returns "unavailable in … mode", ask in chat for the rest of
  the run.
- Under `codex exec`, nobody answers: print the proposal in your final message and stop before
  step 4. The user answers with `codex exec resume`.

## Build in the background (`run_in_background`)

Codex does not notify you when a command ends.

1. Start `index-guard.sh` with escalation as a long-running command, and report the log path it
   prints and the expected finish time.
2. Wait on that session with empty `write_stdin` polls until it exits, then handle the exit code
   as step 5 says.
3. When the user would rather keep the session free, give them the guard command to run in their
   own terminal instead, and stop. A later `$code-index:setup` shows the result through
   `zg --status`.
