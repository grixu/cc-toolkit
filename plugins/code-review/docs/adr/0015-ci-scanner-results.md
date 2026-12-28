# The project's CI scanners confirm findings, and their results are fetched at the merge

Status: accepted

The security lens does not check dependencies, action pinning or secrets in history. Many projects already run
Gitleaks, zizmor or OSV-Scanner in CI, so the answer for this commit exists and the review did not mention it.

**Decision.** `scripts/ci_scanners.mjs` reads, through `gh`, what those three said about the reviewed commit. The report
lists it in a `Static scanners` block that nobody can apply from. A hit on the same code as a `security` finding confirms
that finding. The script acts only when a workflow file names one of the tools, and it installs and runs none of them.

**At the merge, not during preparation.** We planned to fetch the results before the scanners start. A lens that has seen a
hit repeats it, and then its agreement proves nothing. The context directory is what every scanner reads, so the file must
not be there yet. CI also has longer to finish.

**Three sources, the most exact first.** Code scanning alerts, then a SARIF artifact of the run on the exact head commit, then
the outcome of the job. Each result names its source and its commit. A result for an earlier commit is shown as stale and
supports nothing.

**No access is a line, never a failed review.** Reading alerts needs a permission many tokens lack. Whatever cannot be read
becomes `skipped: <reason>`. The reason is written by the script and never copied from the answer.

**Only tool, rule, severity, path and line are kept.** A Gitleaks result can quote the secret in its message and its
snippet. Neither is parsed into our data, the downloaded artifact is deleted, and an error about unreadable JSON is
dropped because it quotes the text.

**The pointer to `/security-review` keeps dependencies** unless OSV-Scanner results for this commit were read. A passed job
is not enough: it may be set never to fail.

**What stays open.** The answer of the alerts API is taken from GitHub's documentation. No repository we could reach let us read
alerts, so that source is tested on recorded answers only. A scanner called through a reusable workflow, or outside
GitHub Actions, is not recognised.

## Considered

- **Running the scanners ourselves.** It would add three tools to install, and repeat what CI did.
- **Turning every hit into a finding.** The author already sees it in CI, and the review would repeat a false alarm it cannot judge.
- **Recognising any tool that uploads SARIF.** Which rules confirm a `security` finding would then be a guess per tool.
