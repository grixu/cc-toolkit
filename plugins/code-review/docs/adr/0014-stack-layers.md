# A stack is recorded in the scope, and each review covers one layer of it

Status: accepted

A branch cut from another open branch was reviewed from the trunk, so every review of the third layer judged the first
two again. Fixes in the lower ones then made the upper ones conflict.

**Decision.** `scripts/stack_layers.mjs` finds the branches below and above the reviewed one and records them as `stack` in
`scope.json`. `/start-cr` asks whether to review this layer or everything from the trunk. `cr-prepare` records the stack and
keeps the base its caller gave.

**Three sources, best first.**

1. `gh stack view --json` knows the base commit of each layer.
2. Open pull requests, chained by head and base branch. Two pull requests on one branch end the chain, with a note.
3. Local branches between the trunk and `HEAD`. A branch merged into this one looks the same as a layer, so this source
   gets a question with no recommended answer.

A source that fails, for any reason, passes the question to the next. `gh` never prompts, and has a time limit.

**The base of a layer is a commit.** When the branch below was amended, its new head is no longer an ancestor, and a plain
merge-base would count its old commits as part of this layer. Git's fork point, read from the branch's reflog, finds the
commit this layer was cut from. A fresh clone has no such reflog. The merge-base is used then, and the report says that
the range may hold old commits.

**The pushed head of a layer wins over the local branch**, because that is what its pull request will merge. The report
names a layer whose local branch differs, and one that could not be fetched.

**The layers above correct the merge.** For a file a later layer changes too, the merge reads that later version. A
defect gone there stays in the report as `(fixed in <branch>)`, report-only, since this layer can merge first. A fix on lines
rewritten there is never applied without its own yes, and never in an auto run.

**Dismissals come from the trunk.** ADR 0013 reads them from the commit the change is compared with. In a stack that commit
belongs to the layer below, which nobody has merged either, so a stack could silence its own review. Entries therefore come
from where the stack leaves the trunk. Those this user recorded on a layer below still count on their machine.

**Fixup commits stay in the layer.** A line that a lower layer introduced gets a normal commit.

**What stays open.**

- When the branch below was squash-merged, GitHub moves the pull request to the trunk, and nothing says that its first
  commits are already merged. The review covers them again until the branch takes in the trunk. With `gh stack` the
  recorded base still holds.
- An amended branch below is invisible to the third source.
- More than 1,000 open pull requests, or a host other than GitHub, leave only the third source.

## Considered

- **Asking for `--base` instead.** It works today, and nobody passes it.
- **Flags on `get_changes.py`.** We planned the `stack` object there. New scripts are Node, and the helpers for git and
  `scope.json` already are.
- **Reviewing the whole stack by default.** The layers below have their own reviews.
