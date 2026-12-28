---
name: cr-prepare
description: >-
  Headless first step of a code review that another workflow drives — resolves the committed
  change against a base, reads the project's conventions and standards once, decides the active
  lens set, and writes all of it to a context directory that cr-scan and cr-merge read. Asks
  nothing and edits nothing in the checkout. Not for interactive use: a person reviews with
  /start-cr.
argument-hint: "--base <ref> --out <dir> [-C <checkout>] [--spec <path> [--spec-focus <codes>]] [--codex] [--omp] [--since-last]"
user-invocable: false
allowed-tools: Read, Bash, Grep, Glob, Write, ToolSearch, mcp__code-review__change_types
---

# cr-prepare — settle what the review covers, once

Arguments: `$ARGUMENTS`

You do `/start-cr`'s Steps 1–2b for a caller that cannot answer questions: nobody reads a question
you ask, so every decision below is taken from the input or reported back, never put to anyone.

- `--base <ref>` — required. The ref the change is measured from; a commit SHA is fine.
- `--out <dir>` — required. The context directory; create it. It is the only place you write.
- `-C <checkout>` — the checkout under review. Defaults to the current directory.
- `--spec <path>` — optional. A spec the `spec` Lens reviews against.
- `--spec-focus "<codes>"` — optional, only with `--spec`. Comma-separated spec element codes and
  decision ids (`DB-1,API-2,D3`) naming the part of the spec this change implements; the `spec`
  and `correctness` Lenses judge the change against those first.
- `--codex`, `--omp` — optional, each on its own. The caller adds that external review through
  Collegium (`${CLAUDE_PLUGIN_ROOT}/references/external-review.md`): `--codex` the OpenAI Codex
  review, `--omp` the omp review. You check neither the settings nor the tools.

- `--since-last` — optional. Limit the review to the files that changed since the last review of this
  branch, and keep a history for the next one. Without it no history is read or written.

A missing `--base` or `--out`, a `-C` that is not a git checkout, a `--spec-focus` without
`--spec`, or a `--spec-focus` that holds no code ends the run with `status: error` and the reason.
Guess nothing.

Read every file this skill names — `scope.md`, `review-setup.md`, each convention and standards
file — with the `Read` tool, one call per file. A `cat` chain through `Bash` is no substitute:
under zsh a separator such as `echo =====` aborts the whole chain, and joined output past a size
is truncated. `Bash` is for `git` and the bundled scripts.

## 1. Resolve the scope

The review covers what the checkout's commits changed since the base — never its uncommitted
work, which belongs to whoever has the checkout open:

```bash
python3 ${CLAUDE_PLUGIN_ROOT}/scripts/get_changes.py -C <checkout> --scope committed --base <ref>
```

A `count` of zero is never a clean review. With an `alternate` in the output, return
`status: empty` and name the alternate ref and its count; without one, return `status: empty`
alone. The caller decides what an empty change means — you do not call it "nothing to review".

Apply `${CLAUDE_PLUGIN_ROOT}/references/scope.md` to the list: which files are judged, which are
skipped and why, and each judged file's kind (`source`, `test`, `iac`, `policy`) from its `## File kinds`
section.

Then type the `source` files when the session has `mcp__code-review__change_types` (look it up with
`ToolSearch`; it exists only when the user configured a decision backend): one call with `checkout`,
`diff_args` from the script, `files` the `source` paths minus deleted ones (status `D` has no head
file to type) and `changed_files` every path in the
change. Its types narrow the lens lists in §2. A `Change types unavailable:` result or a missing tool
narrows nothing, and `change_types` in `scope.json` records why.

An active lens never carries an empty `files` list — a lens with nothing of its kind to read is
inactive, with that reason — and a change that leaves every lens inactive has nothing to judge
either: return `status: empty` with `files: 0 judged` and each skip reason in `skipped`, never
`ready`. Lenses that "pass" over zero files read downstream as a clean review of a change nobody
looked at. A change whose every file is skipped is not always that change: `coherence` judges
every skipped file but dismissals, lockfiles, generated output and real `.env*` files, and an active `spec` maps the
spec against all of them but the dismissals and the real `.env*` files. An all-skipped change that leaves `coherence` a file — a document, a changeset,
config data — is `ready`, with `coherence` (plus `spec` and `hookify` when they count) the only active lenses and
every other lens inactive. One of lockfiles and generated files alone is `ready` only with a
usable `--spec`, `spec` then the only active lens; without one it is `empty`. One of dismissals alone is always
`empty`.

`--spec` counts only when it names a readable local file. Anything else — a URL, a ticket id, a
path that does not open — leaves the `spec` Lens inactive with that reason; never substitute a file
you think was meant. `--spec-focus` is recorded only beside a spec that counts: split it on commas,
trim each code, and keep the codes as given and in their order, without checking them against the
spec — the Lenses that read it report a code they cannot find.

## 2. Conventions, standards, lens set

Settle the conventions note, the standards slot and the active lens set by
`${CLAUDE_PLUGIN_ROOT}/references/review-setup.md`, working the mechanical read `scope.md`
describes inside the checkout. A lens is named by its rules file's basename: `comments`,
`readability`, `tests`, `naming-module`, `objects-patterns`, `simplicity-types`, `correctness`,
`regressions`, `security`, `coherence`, `assumptions`, `performance`, `spec`, `hookify`. The hookify rule files
are looked for in the checkout's own `.claude/`, never in the directory you run from.

## 3. Write the context directory

Write each file with the `Write` tool:

- `conventions.md` — the note exactly as every Scanner will receive it. One text for all lenses.
- `standards.md` — the standards text, or one `## <lens>` section per lens when you pre-sliced it;
  the single word `none` when the root has neither file.
- `scope.json`:

```json
{
  "checkout": "<absolute path>",
  "base": "<the base the script resolved>",
  "base_ref": "<from the script>",
  "diff_args": ["<from the script>"],
  "files": [{ "path": "src/a.ts", "status": "M", "kind": "source", "untracked": false, "types": ["backend"] }],
  "skipped": [{ "path": "pnpm-lock.yaml", "reason": "lockfile" }],
  "spec": "<absolute path, or null>",
  "spec_focus": ["<code from --spec-focus>"],
  "hookify": ["<absolute path of each hookify rule file, in load order>"],
  "change_types": { "backend": "typesafe", "model": "<from the tool>", "typed": 3, "of": 4 },
  "lenses": {
    "active": [{ "lens": "performance", "files": ["src/a.ts"] }],
    "inactive": [{ "lens": "spec", "reason": "no spec named" }]
  }
}
```

The dismissals directory, which `scope.md` keeps from every lens, is `${user_config.dismissals_dir}`;
`.ai/code-review/dismissed` when that reads as a literal `${user_config.…}` text or is empty.

`types` is the list the `change_types` tool returned for that file, left out for a file it did
not type. `change_types` holds the tool's `backend` and `model`, `typed` the files that got at
least one type and `of` the files sent; it is `{ "unavailable": "<reason>" }` when the tool failed,
and `null` when the session has no such tool or the change has no
`source` file left once deleted ones are removed. `spec_focus` is `null` when no focus was given or `spec` is `null`. `hookify` is the gate's file
list when the `hookify` lens is active, and `null` when it is inactive. `files` holds the judged files only. Every lens appears once, active or inactive; an active lens's
`files` is its own list — the `source` subset for `performance`, the `test` and `source` files
minus style sheets for `tests`, the judged list minus its `policy` files and style sheets for
`objects-patterns`, the whole judged list for
`security` and `assumptions`, the whole judged list plus every skipped path but dismissals and real `.env*` files (every one but `.env.example`, `.env.sample`, `.env.template` and `.env.dist`) for `spec`, the whole judged list plus
every skipped path but dismissals, lockfiles, generated output and real `.env*` files, minus the spec, for `coherence`, the
same list with the spec kept for `hookify`, and the
judged list minus its `policy` files for every other lens — and a deleted file (status `D`) only
in the lists `review-setup.md` names for it. With `--codex`, append
`{ "lens": "codex", "files": <the whole judged list> }` to `lenses.active`, and with `--omp` the
same entry with `"lens": "omp"` — only when that list is not empty, and never in
`lenses.inactive`; without its flag there is no such entry. Neither is a lens: neither turns an
`empty` change `ready`. On `status: empty`, write `scope.json` with empty lists and the `alternate` object
the script returned, so the caller can read what you saw.

**Record the stack** the branch belongs to, once `scope.json` is written and the status is `ready`:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/stack_layers.mjs record --context <dir>
```

It adds `stack` to `scope.json`: the branches below and above this one that are not merged yet, and the files a layer
above changes too, for `cr-merge`. It never changes what the review covers, which `--base` decided. A branch that stands
alone gets none, and a command that fails leaves the review without one.

**With `--since-last`**, once `scope.json` is written and the status is `ready`:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/review_state.mjs delta --context <dir>
node ${CLAUDE_PLUGIN_ROOT}/scripts/review_state.mjs narrow --context <dir>
```

`delta` writes the last review's open findings to `earlier.json`. `narrow` keeps in each lens's
`files` what is new for it, moves the rest to `context_files`, and turns a lens with nothing new
inactive. It changes nothing when there is no earlier review or the rules changed since; put its `reason` on the
`incremental:` line below. When it leaves no lens active, the status stays `ready`: the caller runs no
scan, and `cr-merge` reports the findings still open.

**Cut the change into parts** as the last write, when the status is `ready`:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/change_parts.mjs --context <dir>
```

It writes `parts/` and `parts.json`, and adds the part numbers and line counts to `scope.json`; change
neither by hand. A failure, or no `node`, leaves `scope.json` as you wrote it and the review runs
without parts: say why on the `parts:` line below.

## 4. Return

End this skill with this block and nothing after it. The block closes this skill, not the turn: when the prompt that invoked it names further steps, carry them out after it.

```
status: ready | empty | error
context: <dir>
base: <resolved base> · diff_args: <…>
files: <N> judged · <S> skipped
active: <lens, lens, …>
inactive: <lens — reason; …>
parts: <P> · changed lines: <L> — or: none (<reason>)
incremental: <new> of <total> files new since <date> · <F> earlier findings open — or: none (<reason>)
```

The `incremental:` line appears only with `--since-last`. With nothing new, `active:` reads
`none (nothing new since <date>)`.

On `empty`, add `alternate: <ref> — <count> files` when the script returned one, or
`reason: every file skipped` when the count was above zero; on `error`, `reason: <what stopped you>`.

A `codex` or `omp` entry is listed on `active:` like a lens, but the caller dispatches each as its
own `cr-scan --lens <id>` agent, never inside a `--lens` list: inside a list cr-scan answers it with
an error block, and the merge reads that external review as skipped.
