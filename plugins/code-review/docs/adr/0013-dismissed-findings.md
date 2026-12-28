# A finding left on purpose is a committed decision that only the merge reads

Status: accepted

A finding the user left came back in every review of the branch, and in reviews of later branches that touched the
file. People then learn to skim the report.

**Decision.** After the fixes, `/start-cr` asks which of the findings left are fine as they are, and why. Each answer
becomes one file in `.ai/code-review/dismissed/`, committed with the project. `scripts/dismissals.mjs` hands the
merge the entries that still count, and a match moves to `Not flagged`.

**Only the merge reads them.** A scanner that knows what was let go stops looking for it, in other files too. The
script therefore runs after every scanner has delivered, and `scope.md` keeps the entries out of every lens's files.

**A change cannot silence its own review.** Entries come from the commit the change is compared with, or from `HEAD`
when only uncommitted work or named paths are reviewed. The one exception is an entry recorded through `/start-cr` or
renewed through `/code-review:dismissals`: the review history of the branch keeps a hash of the file, so it counts on that
machine until somebody edits it. An entry deleted in the checkout stops counting at once, since that can only bring a
finding back.

**The script decides what may count, the merge decides what matches.** Family, rule, date and unchanged code are
checked by the script, so no model can be talked out of them. Whether two findings make the same point is a judgment.

- `security` and `spec` are never dismissed.
- Neither is a finding under a rule named after a secret, a password or a token, whatever its family: the entry would
  copy the line into a second committed file.
- `correctness`, `regressions`, `coherence` and `assumptions` hold only while the cited lines are unchanged. The
  same line can be right in one function and wrong in its next version.
- Every other family also holds when the code moved on and the finding makes the same point.
- For `standards` and `hookify` the script cannot check that the rule still exists, because the project owns the rules.

**The code is a hash, not a copy.** An entry holds the first cited line to show a reader, and per cited range the
number of its lines, a hash of them without whitespace, and which of how many equal copies it was. When the number of
copies changes, the entry counts as changed: a guess at the nearest copy could silence a finding nobody dismissed.

**The file name is the id.** We planned an `id` field too. Two sources of one name can disagree.

**Counted by kind.** We planned to count every match in `D` of the `Reconciliation` line. `D` holds only entries from
the side-channels, so a dismissed primary finding counts in `P` and an earlier one in `L`, and the sums still close.

**What stays open.** When an entry expires on a file that did not change, a review of only what is new does not judge
that file, so the finding does not return by itself. The report names the expired entry whenever its file is in the
change, and a review of everything judges it again. An entry that is not on the base yet is forgotten with the branch's
review history, which is deleted after 60 days without a review. Then the finding returns.

## Considered

- **A list in `conventions.md` or `CLAUDE.md`.** Every scanner would read it, and it would silence whole rules.
- **One shared file.** Two branches that dismiss something would conflict on it, and so would a committed index.
- **Keeping dismissals in the review history.** They would hold for one person on one machine.
- **Treating an unselected finding as dismissed.** Most are left for lack of time.
