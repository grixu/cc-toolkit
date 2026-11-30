# omp joins as a second external review, independent of Codex

Status: accepted

Builds on [0005](0005-codex-external-review.md). collegium 0.2.0 runs tasks through omp, a harness
that reaches MiniMax, Z.ai and OpenAI models among others. A review can now add an **omp review**
beside the Codex review: its own `omp` entry in `lenses.active`, its own scanner
(`cr-scan --lens omp`), its own `omp.md`, and its own setting, `omp_run`, with the same `always`,
`never` and `ask` values as `collegium_run`. Both follow one contract,
`references/external-review.md`, which replaced `codex-review.md`; the harness, the setting and the
recipients named in the question are the only parts that differ.

**Why a second review rather than a harness choice.** The owner chose two independent readers over
one external review with a switchable harness: the two models do not share training or prompts, so
a finding both report, or one either reports on a Claude lens's code, counts as independent
convergence. The cost is a second run of up to 60 minutes when both are on, which the setting
leaves to the user.

**The change as a file.** omp's read-only run has only `read`, `grep` and `glob`, no shell, so it
cannot run the `git diff` the 0005 contract handed Codex. The scanner now writes the diff to
`<context>/<id>.diff` before the run, and the task text tells either harness to read it. Codex gets
the same file, so the two reviews share one task text.

**What Collegium decides.** Neither review passes a model: Collegium chooses it. For omp it chooses
only among the providers the user mapped with `/collegium:config`; with none mapped, `collegium_run`
answers with an error and the review ends as a skip with that error as its reason.

## Considered options

- **One external review, harness from a setting** — rejected by the owner: one reader at a time,
  and no convergence between two outside models.
- **Keep the `git diff` line and give omp a shell** — rejected: omp has no filesystem sandbox, and
  read-only rests on exposing no tool that writes.
