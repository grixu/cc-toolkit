---
name: collect-eval-case
description: Collect an eval case from real work into the private R2 catalogue - the Claude Code session, the repo at the commit it ran on, the plugins used and what the case can test. Use when the user wants to save a session or a pull request as an eval case, or to gather cases for a plugin's evals.
---

A case is **private**: it holds client code and a verbatim transcript, and this repository is public. The catalogue and
the packed files live in `~/.cache/cc-toolkit/eval-cases/` and R2. Write drafts to the scratchpad. In anything committed
(files, commit messages, PR text) name a case by its `c-…` id alone.

`pnpm eval:cases` does the mechanical work; the header of `scripts/eval-cases.mjs` documents every command and the
draft format. It needs `aws` and `gitleaks` on the PATH.

## 1. Find the session

Run `pnpm eval:cases pull`, then `pnpm eval:cases sessions` with the filters the request gives (`--plugin`, `--skill`,
`--repo`, `--text`, `--since`). A session marked `[headless]` is usually an eval run rather than real work: leave those
out unless the user asked for one. Only this machine's sessions are visible; say so when the wanted one is missing.

Done when every case has one `main` session, plus any `earlier` or `later` session that did part of the same work.

## 2. Pin the commit

`pnpm eval:cases inspect <id>` lists, for each skill call, the commits that may have been checked out, strongest
evidence first. Take the call the case is about.

- With no `headMoves`, take the first candidate.
- With `headMoves`, read the transcript around them. A `git commit -q` prints no SHA, so the first candidate is then
  older than the real one. Confirm a later candidate from git output in the transcript, such as a `git log` or a push.
- `by-date` follows today's branch, which may have been rebased since. Record `evidence: "by-date"` only when nothing
  in the transcript confirms the commit.
- With no candidate in any local clone, ask the user where the repository is. If the commit is gone, drop the case.

What goes in the draft depends on what the skill worked on:

| The skill worked on | `snapshot.commit` | `snapshot.head` |
|---|---|---|
| a checkout (writing code, a spec, a PR body) | the commit checked out at the call | leave out |
| a committed change (a review) | the base the review compared against, from the transcript | the commit that was reviewed |

`evidence` says how you found the commit checked out at the call. Set `dirty` from `dirtyAtStart`, or to `null` when the
call came long after the start. When it is true and the uncommitted work matters to the skill, the snapshot lacks the
very thing under test: say so in `notes`, or drop the case.

Done when each case has a full SHA and you can name the evidence for it.

## 3. Describe it

Read the transcript far enough to know what was asked, what the skill did and how the user reacted. Then write:

- `fits`: each plugin and skill this case can test, with a `use` that names the behaviour ("review of a change whose
  tests mirror the implementation"). It can fit a plugin the session never used.
- `traits`: take tags that `pnpm eval:cases list` already shows before adding one.
- `sets`: one row per existing eval set that uses this change. Its role is `tuning` once any rule or prompt was shaped
  by it.
- `notes`: what a person running the eval must know, such as a missing dependency or a redacted value.

Leave `plugins` out: it is read from the transcripts. A `null` version means the plugin was loaded from a local folder.

## 4. Add and check

1. Run `pnpm eval:cases add <draft.json>`. Exit code 3 means gitleaks found possible secrets. For each hash, open the
   place it names in the source and judge it without repeating the value. Pass `--redact <hash>` for anything that could
   be a real credential and `--accept <hash>` for a test value or an identifier; when unsure, redact.
2. Run `pnpm eval:cases restore <id> <scratchpad folder>`, with `--change` when the case has a `head`. It should report
   `identical to the original commit`. When it does not, the cause must be in `notes`: a redaction, or the files `add`
   listed as not in the snapshot.

Done when every case has been restored once.

## 5. Upload

Show the user one table: id, what it tests, repository and commit, evidence, sessions, size, and what was redacted or
accepted. Tell them about every real credential found, so they can rotate it. Ask before `pnpm eval:cases push`, since
it sends the code and the transcripts off this machine.

Finish with the ids, the catalogue hash the push printed, and what could not be recovered.

To drop a case, for example one with a secret that should not have been kept, run `pnpm eval:cases remove <id>`. It
deletes the case's files from R2 at once.
