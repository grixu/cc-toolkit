# A second review covers only what is new, by each file's change

Status: accepted

People run `/start-cr` several times on one branch: after new commits, after fixes, after a rebase. Each run paid
for every lens over the whole change, about $38 on a large one, to judge mostly what the last run had judged.

**Decision.** After the report, `scripts/review_state.mjs` saves one file per branch: a digest of every file's
change, the lenses that read that change whole, the open findings, and a digest of the rules. The next run compares
digests. A file is new for a lens when its digest differs or that lens did not read it whole. New files go into the
lens's `files`, the rest into `context_files`, which it reads as evidence and does not judge again. A lens with
nothing new does not run.

**Digests, not commits.** The digest is a hash of the file's diff without line numbers and text blob ids. It survives a
rebase, a force-push, and committing work that was reviewed uncommitted. A stored commit id would survive none of these.

**Open findings do not depend on a lens finding them again.** They wait in `earlier.json`, after a full review too,
and the merge closes one only after reading its site. The report then holds every finding still open, so saving it
replaces the old list. The script finds the cited lines by hash and gives their current numbers, but does not
decide: the same defect may be filed under another rule, and an unchanged line can be fixed by its caller.

**Changed rules start over.** The rules digest covers the plugin's rule texts, the project's convention and standards
files at every level, the hookify rules and the spec. The conventions note is left out, because a model words it
differently each time. A git-ignored `CLAUDE.md` or `AGENTS.md` below the root is not seen: git does not list it, and
listing ignored files would read every installed package. A rules directory linked from outside the checkout is not
read either, because a pull request could link the whole disk.

**A moved base does not.** We planned to start over when the base branch changed. A change of base that touches a
file's change already alters its digest, so a second check would mostly re-review files that are the same. The question
names both bases when the names of the base branches differ; the base commit moves with every rebase, so it is not
compared. What stays open: when the base moves and no digest changes, no lens starts,
although the new base may break an unchanged file. The docs tell the user to choose everything then.

**One file, not twenty runs.** We planned to keep the last 20 reports of a branch. Each save carries forward what still
counts, so nothing would read the older ones. A file unused for 60 days is deleted.

**What is on disk.** The store sits under `~/.cache`, readable by its owner only. It holds the findings' text, which
may quote a line, and hashes in place of the code. A `secret-in-source` finding, or one
of a hookify rule named after a secret, keeps neither.

**Saved before the fixes.** A file the apply phase then edits has a new digest, so the next run reviews the fix.

fd3 does not pass `--since-last`: its second pass on a branch already gets the commit its fixes start from as the base.

## Considered

- **Storing the last reviewed commit.** Simple, but lost on every rebase, and it cannot describe uncommitted work.
- **Splitting a file into new and old hunks.** It would save more on large files. A hunk's meaning depends on the rest
  of the file, and a lens that sees half of a change reports what the other half answers.
- **Letting the script close findings whose line is gone.** A moved or reworded line would close a real defect.
