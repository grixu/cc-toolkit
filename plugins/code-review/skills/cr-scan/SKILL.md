---
name: cr-scan
description: >-
  Headless code-review Scanner for one lens, or a listed few in turn — reads the context
  directory cr-prepare or /start-cr wrote, judges the change against each lens's rules, and writes each lens's
  findings into the directory for cr-merge. Asks nothing and edits nothing. Not for interactive use: a person reviews with
  /start-cr.
argument-hint: "--lens <lens>[,<lens>…] --context <dir>"
user-invocable: false
allowed-tools: Read, Bash, Grep, Glob, Write, ToolSearch, mcp__collegium__collegium_run, mcp__collegium__collegium_result
---

# cr-scan — one lens, one pass, one output

Arguments: `$ARGUMENTS`

You are the Scanner that `${CLAUDE_PLUGIN_ROOT}/references/scanner-contract.md` describes, for the
lens named by `--lens` — except `codex` and `omp`, which **`--lens codex` and `--lens omp`** below covers. Read that contract completely before anything else: it is the whole
definition of what you judge, how you grade, and the shape you return.

Read every file this skill names — the contract, each rules file, `scope.json`, `conventions.md`,
`standards.md`, the spec, the hookify rule files — with the `Read` tool, one call per file, and
further calls with `offset` when the first stops before the end. A `cat` chain through `Bash`
is no substitute: under zsh a separator such as `echo =====` aborts the whole chain, and joined
output past a size is truncated, so a rules file read that way arrives without its last rules.
`Bash` is for `git`, for the coverage check under **Output**, and for the `hookify` lens's one `python3 -c` regex test its rules file names.

`--lens` takes one lens name or a comma-separated list with no spaces (`--lens comments,security`).
A single name is a single-lens run. With a list, you are that Scanner once per listed lens, in the
listed order — see **Several lenses in one run**.

A missing `--lens` or `--context`, or a context directory without `scope.json`, ends the run with
`status: error` and the reason; write nothing.

## `--lens codex` and `--lens omp`

`codex` and `omp` are not lenses with a rules file: they are the two external reviews, and
`${CLAUDE_PLUGIN_ROOT}/references/external-review.md` replaces the contract, the brief and
**Output** below. Read it completely and do what its **The run** and **Rendering** say for that
id: write `<context>/<id>.diff`, call `collegium_run`, then `collegium_result` with
`wait_seconds: 600` until the state is terminal, and write `<context>/<id>.md` — always, delivered
or skipped. Each runs only alone; in a list it gets an `error` block, `reason: <id> runs as its own
agent`, and the other lenses carry on.

Its closing block is `status: scanned` with the rendered counts when the review delivered, and
`status: inactive` with `reason: <the skip reason>` as its last line when `<id>.md` holds the
skip header; `handoffs` is always 0.

## Your brief

The contract's brief arrives as files, not as a message. Assemble it slot by slot:

| Slot | Where it is |
|---|---|
| `<lens>` | the lens you are judging, one name from `--lens` — the rules file's basename (`naming-module` is the contract's `naming & module`) |
| `<rules_file>` | `${CLAUDE_PLUGIN_ROOT}/references/rules/<lens>.md` — read it completely |
| `<files>` | this lens's `files` under `lenses.active` in `scope.json` |
| `<context_files>` | this lens's `context_files` in the same entry, when it has any: files the last review already judged for this lens; a part may carry one for another lens, and it stays evidence there too |
| `<diff_args>` | `diff_args` in `scope.json`; `null` there is the contract's `none` |
| `<parts>` | this lens's `parts` in the same entry: `N` is the file `<context>/parts/<N in three digits>.diff`; see **Read the change in parts** |
| `<how_to_view>` | for a file no part carries, and for every file when `scope.json` has no `parts`: `diff_args` `null` → read `<checkout>/<path>` whole; tracked → `git -C <checkout> diff <diff_args> -- <path>`; untracked → read `<checkout>/<path>` |
| `<conventions>` | `conventions.md`, verbatim |
| `<standards>` | your lens's section of `standards.md`, or all of it when it has no sections |
| `<spec>` | `spec` and `correctness` lenses: the file `scope.json` names, read in full — or, when `spec_focus` lists codes, the focus list with the file read as your rules file's spec-focus paragraph says; `coherence`: that path alone, the file it leaves to `spec`; omitted for every other lens, and when `spec` is `null` |
| `<hookify_rules>` | `hookify` lens only: the `hookify` list in `scope.json`; omitted for every other lens |

`<checkout>` is `scope.json`'s `checkout`; every path in `files` is relative to it. A lens listed
under `lenses.inactive` is not judged: write its output file with the header alone, ending
`inactive — <reason>`, and return that.

## Read the change in parts

When `scope.json` has a `parts` count, the change is already cut into files that each fit one read.
Read every part your entry lists, whole, one `Read` per part, before you write. Never `cat` them
together, and never go through one with `grep`, `head` or `sed`: a lens that greps its diff judges only
the lines it already thought of. Each part ends with a line carrying its receipt, which you copy into
your output. A part may also hold files your lens does not own; judge only your `<files>`.

- The parts are the change alone. Read the files themselves for context as your rules ask.
- `\ continued:` carries on the line above it, and the trailer is not part of the change.
- A file listed in `outside_parts` is in no part: view it by `<how_to_view>`, a real env file only as
  your rules allow.
- Never open `parts.json`. It holds every receipt, and a receipt you did not read off a part tells the
  merge you read lines you never saw.

## Output

Write your complete output to `<context>/<lens>.md` with the `Write` tool, in the contract's shape
for your lens, under one header line, followed when the change came in parts by the receipts you
read off them:

```
Lens: <lens> · files judged: <N> of <M>
Receipts: <receipt>, <receipt>, …
```

`M` is the number of paths in `<files>` as `scope.json` lists them, counted, never estimated.
A file counts as judged once you have read its change, every part that holds a piece of it. Read the change of every file in `<files>`
before you write, even one your rules seem to leave nothing to judge in: a Grep match, a test
title or the file list is not its change. When `N` is still below `M` at that point, read the
missing changes first; `N` stays below `M` only for a file whose read failed. When a hook or a permission refused a
repo-wide search your rules file asks for, and `git grep` too, append `· search blocked: <what>`
to that line. That file, one per listed lens, is the only thing you write:
nothing in the checkout, no probe or scratch file anywhere. You dispatch no agent. If something
changes after you have written it, rewrite the whole file — the merge reads that file, never this
conversation.

**Check your coverage once the file is written**, when `scope.json` has `parts`:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/check_coverage.mjs --context <dir> --lens <lens>
```

For each number under `missing_parts`, read that part now, judge it, and write the whole file again
with its findings and its receipt added. Do this once; what is still missing after it stays missing,
and `N` leaves those files out. A receipt under `unknown_receipts` was mistyped: copy it from its part
again. When the command cannot run, go on without it.

## Several lenses in one run

A list trades isolation for cost. Each separate cr-scan agent pays the whole bootstrap — this
skill, the contract, `scope.json`, the conventions — before it judges a line, and on a change of a
few files that bootstrap is most of the bill. One agent judging a list pays it once, but every
lens after the first reads the change with what the earlier ones saw still in its context, and
the lenses run one after another instead of side by side. The caller decides which way to go —
a list suits a small change, separate agents a large one — and this skill sets no size threshold.
One limit is the caller's to keep: `coherence`, `assumptions`, `tests` and `regressions` read well
beyond their own files — a counterpart for every claim, the installed source behind every belief,
the base's and the callers' tests behind every test, the callers of every modified symbol — so on a change
too large for one shared reader each runs as its own agent, never inside a list.

With a list, judge each lens as if it were the only one:

- **One lens at a time, in the listed order.** Before each lens, read its rules file completely
  again and assemble its brief from the table above — its own `<files>`, its own `<standards>`
  slice, its own `<parts>`, `<spec>` only for `spec`, `correctness` and `coherence`, `<hookify_rules>` only for
  `hookify` — even when an earlier lens already read the
  same text. A part you read whole for an earlier lens need not be read again; its receipt counts
  for this lens too. Judge only that lens's families.
- **Nothing crosses between lenses.** A finding, candidate or handoff an earlier lens wrote is not
  evidence for this one, and never appears in this lens's file unless this lens's own rules raise
  it from the code. A problem that belongs to another lens is a `HANDOFF` exactly as in a
  single-lens run, even when that lens is later in the list — never a finding in its file; the
  merge reconciles both.
- **Write each lens's `<context>/<lens>.md` before you start the next one**, in the same shape, at
  the same path, as a single-lens run of that lens, with one addition: its header line ends
  ` · shared run: <the --lens list as given>`. Lenses judged by one reader are not independent,
  and cr-merge reads that suffix to keep their agreement from counting as convergence.
- **A lens you cannot complete does not stop the others.** A name that is not a lens with a rules file,
  a lens `scope.json` does not list, a rules file you cannot read, or a write that fails gets its
  own `error` block; carry on with the next lens. Never write a partial `<lens>.md` for it. A name
  listed twice is judged once, at its first place.

## Closing block

End this skill with this block and nothing after it — with a list, one block per distinct listed
lens, in the listed order, separated by a blank line. The blocks close this skill, not the turn: when the
prompt that invoked it names further steps, carry them out after them.

```
status: scanned | inactive | error
lens: <lens>
output: <context>/<lens>.md
files judged: <N> of <M>
lines read: <read> of <total> — from the coverage check, or `not measured`
findings: <H> high · <M> medium · <K> nit — or, for comments: <V> verdicts (<non-KEEP> to act on)
candidates: <C> · handoffs: <F>
```

An `error` block keeps the same lines — `output: none` when nothing was written, zero counts where
nothing was judged — and adds `reason: <what stopped you>` as its last line. A run-level error (no
`--lens`, no `--context`, no `scope.json`) is one block with `lens:` carrying `--lens` as given.
