---
name: cr-merge
description: >-
  Headless last step of a code review that another workflow drives — merges the lens outputs
  cr-scan wrote into one re-graded report, writes it into the context directory, and returns every
  finding with its fix and risk class in a fixed line shape. Asks nothing and applies nothing. Not
  for interactive use: a person reviews with /start-cr.
argument-hint: "--context <dir>"
user-invocable: false
allowed-tools: Read, Bash, Grep, Glob, Write
---

# cr-merge — one report from N lenses

Arguments: `$ARGUMENTS`

You do `/start-cr`'s Steps 4–5 for a caller that applies fixes itself: nobody reads a question you
ask, and nothing you do edits the checkout.

A missing `--context`, or a directory without `scope.json`, ends the run with `status: error` and
the reason. Those two are the only `error` cases: nothing after them changes `status`.

Read every file this skill names — the contract, `severity.md`, `scope.json`, `conventions.md`,
each lens file — with the `Read` tool, one call per file, and further calls with `offset` when the
first stops before the end. A `cat` chain through `Bash` is no
substitute: under zsh a separator such as `echo =====` aborts the whole chain, and joined output
past a size is truncated, so a lens file read that way loses its last entries. `Bash` is for `git` and the
contract's coverage check, and the dismissals, the CI scanners and the save in §2.

## 1. Check that every lens delivered

`scope.json`'s `lenses.active` names the lenses that had to run. Each needs `<lens>.md` in the
context directory, opening with its `Lens:` header line. A file that is missing, has no header, or
presents itself as an amendment or a partial list is a lens that has **not** reported: do not merge
around it. Return `status: incomplete` with those lenses named and write no report — the caller
runs them again. A review missing a lens is never passed off as whole.

A `codex` or `omp` entry is the exception: each is an external review, not a lens. An `<id>.md`
that is missing, has no header, or reads `Lens: <id> · skipped: <reason>` is `skipped: <id> —
<reason>` (`no output` for the first two), never `incomplete`; the merge goes on without it, as
the contract's external-review clause says.

## 2. Merge and render

Read `${CLAUDE_PLUGIN_ROOT}/references/merge-contract.md` completely and follow it: the **Merge and
re-grade** half over the lens files, then **Fix risk** to give every kept finding its class, then
the **Report** half's skeleton. Pre-read the change the way `/start-cr` does while its Scanners
run — every file under `<context>/parts/`, one `Read` each, or without parts
`git -C <checkout> diff <diff_args> -- <path>` per file in `scope.json` — so `(verify)`
resolution and the fix checks read the code, not the lens's account of it; the file-growth check
runs here too. When `parts` in `scope.json` is above 6, or without parts the change is above 2,000
lines, this replaces the pre-read: open the lines each finding cites in the checkout, and that file's part or diff
when the finding is about what the change removed or altered. Its `Conventions` line comes from `conventions.md`, the `Tally`'s lens count and
skipped reasons and `Change types` clause from `scope.json`, and its `External review` clause from `codex.md` and `omp.md`.

Before you merge, fetch what the project dismissed:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/dismissals.mjs match --context <dir> --dir '${user_config.dismissals_dir}'
```

It writes `<context>/dismissed.json` for the contract's **Dismissed findings** rule. When it fails or there is no
`node`, nothing is dismissed: say why in the `Tally` and go on.

Fetch what the project's CI scanners said about this commit, for the contract's **CI scanners** rule and the `Static scanners` block:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/ci_scanners.mjs --context <dir>
```

When it fails or there is no `node`, leave the block out. Never open a scanner's own report, log or artifact: it may quote
the secret it found.

Write the rendered report, `Reconciliation` line first and never collapsed, to `<context>/cr-report.md` with the
`Write` tool. It is the only file you write yourself. A write that fails leaves the merge standing:
return `status: merged` with every finding and `report: none (<the reason the write failed>)`.

When `<context>` holds `earlier.json`, the contract's **Earlier findings** rule joins the last review's
open findings in; with no lens active they are the whole report. When `<context>` holds `digests.json`, save the review for the next one, once the report is written:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/review_state.mjs save --context <dir>
```

Bullets it prints under `unparsed` are not in the skeleton's shape: write the report again with them
corrected and save again. A save that fails changes nothing in the result.

## 3. Return

End this skill with this block and nothing after it. The block closes this skill, not the turn: when the prompt that invoked it names further steps, carry them out after it. One line per finding the report keeps, boy-scout
included, in the report's order:

```
status: merged | incomplete | error
report: <context>/cr-report.md | none (<reason>)
lenses: <L> of <A> (skipped: <lens — reason; …>; partial: <lens — K of M files, or lines; …>)
findings:
- <severity> · <family> · <rule> · <path>:L<lines> · <safe | structural | report-only> — <the fix, as a clause>
- comments · R<n> · <VERDICT> · <path>:L<line> · <safe | structural | report-only> — <the fix>
unowned:
- <each Not flagged bullet that is a real problem merely without a rule, verbatim>
security-review: <the Skipped line's /security-review pointer clause verbatim, naming the files>
```

`codex` and `omp` never appear on the `lenses` line, skipped or not; the report's `Tally` carries them.

A `spec` · missing-requirement anchors to the spec's own path and lines. A boy-scout finding says
`boy-scout` after its class. With nothing to report, write `findings: none` — the report still
exists, and the tally in it is the evidence that the review ran.

`unowned` carries what the findings list cannot: a problem the merge confirmed that no rule names
sits in `Not flagged` as its own bullet, and a caller that reads only this block would never see
it. Copy each such bullet as the report renders it; a look-alike passed on as a genuine
non-finding stays out. With none, write the single line `unowned: none`. `security-review` copies
the clause of the report's `Skipped` line that sends files to `/security-review`, file names
included; when nothing skipped calls for it, write `security-review: none`.
