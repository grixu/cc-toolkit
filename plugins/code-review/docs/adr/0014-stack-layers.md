# A stack is recorded in the scope, and each review covers one layer of it

Status: accepted

A branch cut from another open branch was reviewed from the trunk, so every review of the third layer judged the first
two again. Fixes in the lower ones then made the upper ones conflict.

**Decision.** `scripts/stack_layers.mjs` finds the branches below and above the reviewed one and records them as `stack` in
`scope.json`. `/start-cr` asks whether to review this layer, everything from the trunk up to it, or the whole stack. `cr-prepare` records the stack and
keeps the base its caller gave.

**Three sources, best first.**

1. `gh stack view --json` recorded a base commit for each layer. It is one candidate: a layer that took in the one below
   since then starts later. Its head commits are not used, because they are as old as the extension's last command.
2. Open pull requests, chained by head and base branch. Two pull requests on one branch end the chain, with a note. A
   pull request that merges the trunk into another branch is a release, not a layer.
3. Local branches between the trunk and `HEAD`. A branch merged into this one looks the same as a layer, so this source
   gets a question with no recommended answer.

A source that fails, for any reason, passes the question to the next. `gh` never prompts, and has a time limit.

**The base of a layer is a commit.** When the branch below was amended, its new head is no longer an ancestor, and a plain
merge-base would count its old commits as part of this layer. Git's fork point, read from the branch's reflog, finds the
commit this layer was cut from. A fresh clone has no such reflog. The merge-base is used then, and the report says that
the range may hold old commits.

**The pushed head of a layer wins over the local branch**, because that is what its pull request will merge. The report
names a layer whose local branch differs. One that could not be fetched is not read, even when a local branch exists,
since that branch may hold a fix nobody pushed. The start of a layer is the exception: commits it shares with the local branch
below are never its own, pushed or not.

**The layers above correct the merge.** For a file a later layer changes too, the merge reads that later version. A
defect gone there stays in the report as `(fixed in <branch>)`, report-only, since this layer can merge first. A fix on lines
rewritten there is never applied without its own yes, and never in an auto run; `cr-merge` has nobody to ask and returns it
as report-only. A layer cut before this one's latest change to a file never saw that version, so it says nothing about it.

**Dismissals come from the trunk.** ADR 0013 reads them from the commit the change is compared with. In a stack that commit
belongs to the layer below, which nobody has merged either, so a stack could silence its own review. Entries therefore come
from where the stack leaves the trunk. Those this user recorded on a layer below still count on their machine, and in a review of the whole stack those from any layer. Two cases keep
the base commit: layers guessed from local branches, where a shared `develop` looks like a layer, and a lowest pull request
built on a branch without one, whose head lies inside the reviewed change.

**Fixup commits stay in the layer.** A line that a lower layer introduced gets a normal commit.

**`--stack` reviews every layer as one change.** One set of Scanners reads the trunk to the top, in a detached worktree
unless the user's checkout is already there and clean.
`git blame` at the top names the commit behind each cited line, and the layer that holds the commit gets the finding. Lines
that no layer wrote are left to the merge, which reads what each layer did to the file. Only the checked-out layer is
edited: a commit in any other would leave the layers above it behind. There is no history, because the next review of one layer compares with
that layer's own base, and no dismissal, which belongs to a review of the layer. A defect that one layer adds and a later one fixes does
not show, and the report says so.

**What stays open.**

- When the branch below was squash-merged, GitHub moves the pull request to the trunk, and nothing says that its first
  commits are already merged. The review covers them again until the branch takes in the trunk. With `gh stack` the
  recorded base still holds.
- An amended branch below is invisible to the third source.
- A shared `develop` with an open pull request into the trunk looks like a layer to the second source.
- More than 1,000 open pull requests, or a host other than GitHub, rule out the second source.

## Considered

- **Asking for `--base` instead.** It works today, and nobody passes it.
- **Flags on `get_changes.py`.** We planned the `stack` object there. New scripts are Node, and the helpers for git and
  `scope.json` already are.
- **Reviewing the whole stack by default.** The layers below have their own reviews.
