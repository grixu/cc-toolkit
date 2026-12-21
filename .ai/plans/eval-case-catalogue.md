# Shared eval case catalogue and a skill that fills it

## Goal

1. One `catalogue.json` describes every eval case drawn from real work: source, repo snapshot, session
   transcript, plugins used, what the case is good for, and its traits. It lives in R2 beside the data.
2. A repo skill, `collect-eval-case`, adds a case the same way every time: find the session, find the commit,
   pack both, write the entry, upload.

This repository is public, so nothing committed may say where a case came from. That covers repository and client
names, PR numbers, ticket keys, commit SHAs, session ids and home paths. Committed files refer to a case by its opaque
id only. This plan follows the same rule.

## What exists today

- `scripts/eval-data.mjs` packs a whole suite into one tarball and pins its hash in a committed `eval-data.json`.
  It suits frozen sets. It does not suit a growing one: adding a case uploads the whole suite again.
- The private `fd3/real-runs` set already has scripts that copy transcripts with their subagents and archive a repo
  at a commit. They have one machine's paths and fd3's stages built in. The new CLI takes over their approach.
- The other sets each have their own record shape, so nothing shows that one PR sits in two of them.
- Of the 32 sessions on this machine, about 10 are headless eval runs, not real work. 22 of the 32 record the commit they started from, and all 22 commits still exist in a
  local clone, although 12 of those sessions ran in a worktree that is now gone. 10 of the 22 started with uncommitted
  changes. The other 10 sessions record no start commit.
- The session store here starts on 2026-12-01. Older sessions are on another machine or only in the R2 sets.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| R2 layout | `eval-cases/catalogue.json`, `eval-cases/catalogue/<sha256>.json` (every past version), `eval-cases/objects/<sha256>.tar.gz` | Adding a case uploads only its new files. Two cases on one commit share one snapshot |
| Pin in git | None. A run writes the catalogue's hash in its git-ignored `RUNS.md`, and `pull --version <sha256>` restores it | Leaves no trace in git and no merge conflicts between branches |
| Two machines writing at once | Upload `catalogue.json` with `aws s3api put-object --if-match <etag>`. On 412, pull, merge by case id, retry | R2 documents `If-Match` on `PutObject` as atomic |
| Local copy | `~/.cache/cc-toolkit/eval-cases/`, mode 0700 | Outside the repo, so it cannot be committed, and all worktrees share it |
| Case id | `c-` and 8 random hex characters | A readable name would leak the source into committed eval configs |
| Existing sets | Stay where they are, with their pins. The catalogue points into them | Their scripts and results depend on the current paths |
| Hand-written fixtures | Not in the catalogue | They are committed in full and have no private source |

## Catalogue entry

```json
{
  "schema": 1,
  "cases": [
    {
      "id": "c-7f3a91d2",
      "addedAt": "2026-12-12T10:00:00Z",
      "title": "one line for a human",
      "source": {
        "kind": "session | pr",
        "repo": "<owner>/<repo>",
        "remote": "<git url>",
        "branch": "<branch>",
        "pr": null
      },
      "snapshot": {
        "commit": "<40-character sha the work started from>",
        "file": "objects/<sha256>.tar.gz",
        "evidence": "session-start | transcript | reflog | by-date | pr",
        "dirty": false,
        "change": { "head": "<sha>", "file": "objects/<sha256>.tar.gz" }
      },
      "sessions": [
        {
          "id": "<session uuid>",
          "file": "objects/<sha256>.tar.gz",
          "role": "main | earlier | later",
          "startedAt": "…",
          "endedAt": "…",
          "claudeCode": "2.1.337",
          "models": ["claude-opus-5-5"]
        }
      ],
      "plugins": [
        { "name": "code-review", "version": "0.16.0", "skills": ["code-review:review"] }
      ],
      "fits": [
        { "plugin": "code-review", "skill": "review", "use": "what this case can test" }
      ],
      "traits": {
        "languages": ["typescript"],
        "area": ["backend"],
        "changeType": "feature | fix | refactor | tests | docs | config | migration",
        "size": { "files": 12, "lines": 340 },
        "tags": ["free-form"]
      },
      "sets": [
        { "set": "code-review/<set>", "path": "<path inside the set>", "role": "tuning | control", "label": "owner | model | history | none" }
      ],
      "notes": "caveats, such as what could not be recovered"
    }
  ]
}
```

- `snapshot.change` is there only when the case needs an outcome, for example a diff to review. It holds
  `git diff --binary <commit> <head>` and the commit messages.
- `snapshot.evidence` says how the commit was found. `by-date` is a guess, and the skill says so when it shows the case.
- `dirty: true` means the session started with uncommitted changes, which the snapshot does not contain.
- `plugins[].version` is `null` when the transcript does not show it, as with a plugin loaded from a local folder.
- `sets[]` records reuse: a pull request with any `tuning` row, on any of its commits, is no longer a clean control case.
- An older case may have no `sessions`, and its `file` fields may be `null` when `sets[].path` already holds the data.

## Steps

### 1. Storage CLI: `scripts/eval-cases.mjs`

- [x] Move the R2 client out of `scripts/eval-data.mjs` into `scripts/lib/r2.mjs` and use it in both. Leave the two
  `data.mjs` files in dev-kit alone.
- [x] Make the client say that the `aws` CLI is missing and how to install it (`uv tool install awscli`). Today the
  command fails with no reason given.
- [x] Add `"eval:cases": "bash scripts/with-r2-keys.sh node scripts/eval-cases.mjs"` to `package.json`.
- [x] `pull [--version <sha256>]` fetches the catalogue only. Case files download on first use, with their hash checked.
- [x] `list [--plugin p] [--skill s] [--tag t] [--control]` filters cases, so a suite can pick its own.
- [x] `add <draft.json>` checks the entry, packs the snapshot and sessions into `objects/`, and writes the entry locally.
  It rejects a missing required field, an unknown enum value, and a duplicate (same repo, commit, head and main session).
- [x] `add` scans what it packs with `gitleaks` and stops on a finding. It groups findings by secret and names each by a
  hash, never by value. `--redact <hash>` replaces it in the packed copy and `--accept <hash>` keeps it. One exception in
  `scripts/gitleaks-eval-cases.toml` covers API beta header names, which made up over 98% of the findings on real
  transcripts.
- [x] `push` uploads missing objects first, then the versioned catalogue, then `catalogue.json` with `--if-match`
  (`--if-none-match '*'` the first time).
- [x] `restore <id> <dir>` unpacks the snapshot into an empty folder and makes it a git repo with one commit. With
  `--change` it applies the change as a second commit.
- [x] Pack with `COPYFILE_DISABLE=1` here and in `eval-data.mjs`, which also gets `--exclude '._*'`: the current sets carry about
  21,000 macOS `._*` files.
- [x] Test the entry check, the merge by id and the 412 retry with `node --test`, using a fake R2 client.

### 2. Skill: `.claude/skills/collect-eval-case/`

Changed while building: `find-sessions.mjs` became the CLI's `sessions` and `inspect` commands, since both need the same
transcript reader as `add`. The skill is `SKILL.md` alone.

`SKILL.md` holds the workflow, and `scripts/find-sessions.mjs` does the searching. Write the skill with the
`writing-for-agents` skill. Its description covers "collect / save this session as an eval case".

- [x] **Find the session.** `find-sessions.mjs` takes a session id, or any of `--repo`, `--plugin`, `--skill`, `--since`,
  `--until` and `--text`. It searches `~/.claude/projects` and `~/.ccs/**/projects`, and counts a symlinked store once. It
  prints id, dates, folder, branch, plugins and the first prompt.
- [x] **Read the facts from it.** Plugins and skills come from `attributionPlugin`, `Skill` calls and `<command-name>`.
  Versions come from the `plugins/cache/<market>/<plugin>/<version>` paths. Subagent transcripts count too.
- [x] **Find the commit.** The target is the commit checked out when the evaluated skill was called, which can be later
  than the session start. Try in order:
  1. the start commit in the session's git status, moved forward by commits the transcript shows before the call;
  2. a SHA printed by a git command just before the call;
  3. the clone's reflog at that time;
  4. `git rev-list -1 --before=<time> <branch>`.

  Look in the session's folder first, then in any local clone with the same remote, because worktrees disappear.
  Stop and ask when no clone has the commit.
- [x] **Describe the case.** The agent drafts `title`, `fits`, `traits` and `notes` from the transcript and the diff. It
  reuses tags that `list` already shows before making a new one.
- [x] **Check it.** Run `add`, then `restore` into the scratchpad, and compare its file list with
  `git ls-tree -r <commit>`. Files that `export-ignore`, submodules or LFS leave out go into `notes`.
- [x] **Confirm and upload.** Show one table: case, commit and its evidence, sessions, plugins, fits, size. Run `push`
  after the user agrees, since it sends private code and a verbatim transcript out of the machine.
- [x] **Report.** Give the new ids and what could not be recovered. Names of private sources stay out of commits, PR
  text and committed files.

### 3. Fill the catalogue from the existing sets

- [x] Write a one-off import in the scratchpad, not in the repo. It reads each private set and makes one entry per
  distinct change, with one `sets[]` row for each set that uses it. Changed: a change is keyed by repo and head, not by
  base too, because sets took different bases for the same head. The entry's `notes` say when they did.
- [x] Map `fd3/real-runs` in full: it already has commits, archives, transcripts and plugin versions. The entries point
  at the set's own files, so nothing is uploaded twice.
- [x] Map the PR-based sets. Where only a session id survives, the entry keeps the id with `file: null`.
- [x] Set `role` from each set's `RUNS.md` and the experiment log. A PR whose findings shaped a rule is `tuning`, even if
  its set was once called held-out.
- [x] Added: `list --control` judges the whole pull request, not one entry, because one PR sits in several entries at
  different commits. With `--plugin`, only that plugin's sets count.
- [x] Have the user check the `tuning` / `control` split before the first push. Pushed on 2026-12-20: 596 cases.
- [x] Added on the owner's request: removing a case deletes its files in R2 at once. `push` deletes every file that
  only removed cases named, `pull` drops them locally, and `remove <id>` does both in one call.
- [x] Pin the experiment set that so far exists in one worktree only, through `pnpm eval:data push code-review`, before
  importing it. Its repository clones and worktrees are left out: the case table holds the commits to rebuild them.
- [x] Added after merging main on 2026-12-21: the fifth held-out batch of the tests lens, as 7 `control` cases (it
  rejected one rule change and shaped none). Its rows are also appended to the set's first table, so the import skips
  them there. Its mined candidate file and triage table hold no unscanned labelled change, so they add no case. The
  hand-written evals that came with it live in git and have no private source, so the catalogue does not list them.

### 4. Remove source traces from the current tree

- [x] Keep the list of private names in the R2 cache folder, and search the tracked files with it. Also kept there: the
  map from the `pr-uNN` stand-ins to the pull requests the catalogue lacks.
- [x] Replace names, PR numbers, SHAs and ticket keys with neutral wording or case ids in: older plans, the code-review
  experiment log, the suite READMEs, and the dev-kit fixture that carries a real ticket and PR description. Done in #100;
  the code-review rule example and code-story docs had real keys too.
- [ ] Run the affected dev-kit cases after changing that fixture and its check. Not run yet: the 1Password service
  account cannot read the eval tokens. The sandboxes rebuild with the new names.

### 5. Rules and docs

- [ ] `.claude/rules/evals.md`: say when to use the catalogue (a case from real work) and when `eval:data` (a frozen set),
  and state the no-source-in-git rule.
- [ ] `plugins/code-review/evals/README.md`: correct the description of what the tarball holds.

## Done when

- `pnpm eval:cases pull` on a clean machine gives the catalogue, and `restore` rebuilds a case from it.
- The skill has collected two real sessions end to end: one whose worktree is gone, and one that started with
  uncommitted changes.
- One `list` call shows which PRs are still clean control cases for `code-review`.
- A search of the tracked files for the private names finds nothing.

## Order

Steps 1 and 2 go in one PR, with the pin and the `--control` change from step 3. Steps 4 and 5 go in a second.

## Cases this does not solve

- Uncommitted changes at session start are only marked, not recovered.
- A commit that was rebased away and garbage-collected cannot be archived. The case is skipped.
- Sessions on another machine have to be collected there. The skill works the same, and `--if-match` keeps both safe.
- Work that spans several repositories: an entry has one snapshot. The one known case keeps its second archive in
  its set, and `notes` says so.

## Decided by the owner (2026-12-12)

1. Scan for secrets with `gitleaks` before a case is stored.
2. Clean the current files only (step 4) and leave the git history alone.

## Decided by the owner (2026-12-20)

1. The `tuning` / `control` split stands as imported.
2. Plain review runs recorded in `correctness-gt` count as `tuning`.
3. A removed case's files are deleted from R2 straight away, so no orphans pile up.
