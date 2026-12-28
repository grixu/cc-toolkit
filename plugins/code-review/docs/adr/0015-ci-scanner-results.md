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
supports nothing. Neither does any result when the review covers uncommitted edits, because CI has not seen them.

**A partial result is not a clean one.** When one analysis failed or is older, one report or one list of artifacts or jobs
cannot be read, or one job did not finish, the script goes on to the next source instead of listing what it has. It does the
same when a job failed and there are fewer reports than jobs, or fewer reports with a hit than failed jobs, because that job
may have broken before it uploaded its report.

**No access is a line, never a failed review.** Reading alerts needs a permission many tokens lack. Whatever cannot be read
becomes `skipped: <reason>`. The reason is written by the script and never copied from the answer.

**Only tool, rule, severity, path and line are kept.** A Gitleaks result can quote the secret in its message and its
snippet. Neither is parsed into our data, the downloaded artifact is deleted, and an error about unreadable JSON is
dropped because it quotes the text.

**The pointer to `/security-review` keeps dependencies** unless OSV-Scanner results for this commit were read. A passed job
is not enough: it may be set never to fail.

**What stays open.** The answer of the alerts API is taken from GitHub's documentation. No repository we could reach let us read
alerts, so that source is tested on recorded answers only. A scanner is not recognised when the
workflow calls it through a reusable workflow of another name, or when it runs outside GitHub Actions. When two workflows name
the same scanner and only one ran on the commit, that one answers alone: the other may be a nightly scan that never runs on a
pull request, and nothing tells that apart from one that should have run. Reports are counted, not matched to
their jobs, so a job that uploads two of them can hide one that failed without any. For a pull request
from a fork, no earlier result is looked up, since its branch may share a name with one here. The author of a pull request
can change the workflow that produces the artifact, so an OSV-Scanner result can be forged. It costs the reader the
dependency part of the pointer to `/security-review`, and the change to the workflow is in the review.

## Considered

- **Running the scanners ourselves.** It would add three tools to install, and repeat what CI did.
- **Turning every hit into a finding.** The author already sees it in CI, and the review would repeat a false alarm it cannot judge.
- **Recognising any tool that uploads SARIF.** Which rules confirm a `security` finding would then be a guess per tool.
