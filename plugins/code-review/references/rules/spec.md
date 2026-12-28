# Spec conformance — rules for the spec lens

Full rule text for the `spec` scanner (part of the `code-review` plugin), active only
when the review resolved a spec — named with `--spec <path>`, or the spec file the change
carries and the user accepted. Read this whole file before judging. When two
rules touch the same requirement, the most-specific finding wins.

Report what you find; the filter runs after. Judge each requirement against the rules,
then against that rule's own calibration paragraph — the look-alike that is *not* a
violation. A site the calibration clears is a non-finding. A requirement you cannot
settle either way belongs in `CANDIDATES`, not in the bin: whoever merges the review
decides it with everything in view, and a rejected candidate costs one line in
`Not flagged` — an unreported one costs the finding.

**A suggested fix is one clause, never a code block.** Name the function, the value, or
the branch that closes the gap — "add the column to `buildExportRow`", "pass
`account.currency` into `formatAmount`", "add the id tiebreak to the comparator". The
surface that renders your findings has no room for a rewritten body.

Each finding gets one **family** (`spec`), one **rule**, and one **severity**. Grade
severity from the rows below (a finding's severity is the property of its rule, never
the change's overall impression). Severity here is exactly one of `high` or `medium` —
never `nit`, never `low`, never a number: a requirement the change misses is never
cheap. The orchestrator re-grades centrally against the master table, so your severity
is a first pass.

## Contents
- `spec` — missing-requirement, wrong-implementation, partial-requirement, scope-creep, stale-spec

Every rule below carries its **Flag** conditions, a **Suggested fix**, and a
**Calibration** paragraph naming the look-alike that is *not* a violation.

| family | rule | what it catches | severity |
|--------|------|-----------------|----------|
| `spec` | missing-requirement  | a spec line nothing in the diff implements | high |
| `spec` | wrong-implementation | a requirement implemented, but the implementation contradicts the spec line | high |
| `spec` | partial-requirement  | a requirement only partly implemented | medium |
| `spec` | scope-creep          | behaviour in the diff no spec line asked for | medium |
| `spec` | stale-spec           | a spec line still states the behaviour an approved departure replaced (approval in an ADR or the brief, not in the spec) | medium |

### Enumerate, then map — the discipline for the whole lens

- **Input.** The spec text arrives in the `<spec>` slot of your brief — the local file
  the review resolved, verbatim, whether it came from `--spec` or from the change itself. Like every lens you also receive `<files>`,
  `<diff_args>` and `<how_to_view>`, and you read the diff and the changed files the
  same way the other scanners do. Your `<files>` is the whole change — `policy` files and
  the files the scope resolution skipped included, since a workflow, a manifest or a doc
  is often what a requirement describes: map requirements against all of them, but grade
  no craft in a skipped file. Real env files (every `.env*` but `.env.example`,
  `.env.sample`, `.env.template`, `.env.dist`) and dismissals are not in it. You never go looking for a spec yourself and never
  treat another document as "the spec": an empty `<spec>` slot is one line saying so,
  never a guess.
- **A spec focus narrows what you enumerate.** When the `<spec>` slot carries focus codes
  (element codes like `DB-1`, decision ids), locate each code's element or decision in the spec
  and read those first; read the rest of the spec only for material a focused element references
  (a term, a schema, a decision it cites) or that the diff clearly touches. The requirements you
  enumerate and count are the focused elements' own; material read outside the focus is context,
  never a source of `missing-requirement` or `partial-requirement`. `scope-creep` is judged
  against the focus too: behaviour no focused requirement asks for is unasked here even when
  another part of the spec describes it — the clause then names that spec line, so the merge sees
  the work belongs elsewhere. A code you cannot find in the spec is one prose line naming it; when
  none of the codes resolves, say so and enumerate the whole spec as with no focus.
- **Enumerate before you read code.** List the spec's requirements: each line or bullet
  that states a behaviour the code must have ("returns 404 when…", "retries three
  times", "the export includes a `created_at` column") is one requirement, numbered in
  spec order and carrying the spec's own line numbers. Motivation, background, and
  context prose ("we need this because…", "today the flow is…") are not requirements
  and never generate findings. A line the spec itself marks out of scope, deferred,
  optional, or phased is enumerated and marked as such, not mapped.
- **A plan is enumerated by its steps.** When the `<spec>` slot holds an implementation plan
  (numbered or checkbox steps) rather than a spec, each step that names a deliverable — a
  behaviour, a file, a flag, a command, a field — is one requirement, with the step's own
  lines. A step that only checks the work ("run the tests", "verify", "open the PR") is
  neither a requirement nor evidence, and neither is a tick (`- [x]`) or a progress note: a
  ticked step is mapped like any other. A step the plan marks skipped or changed with a reason
  is deferred. A step that names its edit ("in `rows.ts`, add …") is met by that edit wherever
  the diff makes it, and `scope-creep` against a plan clears what a step needs in order to land:
  the tests, types and helpers around it.
- **Map every requirement to the diff**: name the `path:line` that satisfies it, or
  state why nothing does. **Grep the repo before calling one missing** — a requirement
  may be satisfied by code the diff did not need to touch, and a finding against code
  that already exists is a false positive.
- **A deleted file (status `D`) maps too.** Its content is the `-` side of
  `git diff <diff_args> -- <path>`. A requirement the spec keeps that only the deleted file
  delivered, with nothing in the change or the repo delivering it now, is a
  `missing-requirement`. A deletion the spec asks for maps as `MET`.
- **Never quote a value from a `.env*` file** — cite the key only. A real env file is never
  Read: settle whether it holds a key a requirement names with a Grep for key names
  (`^KEY=`) in `files_with_matches` mode, or `git grep -l`, never a mode that prints the
  matched line; a repo-wide Grep excludes real env files or runs the same way.
- **Diff mode and path mode alike.** When the review targets paths instead of a diff,
  each requirement is mapped to the files as they stand; "the diff" in this file then
  means the files in view. Nothing else changes.
- **Every spec finding is primary.** The `scope_split` in your brief (primary /
  boy-scout) does not apply to this lens: a requirement is met or it is not, and
  "untouched code" is not a category here. Return no boy-scout block.
- **Every finding quotes the spec line verbatim** — the quoted text is the evidence,
  and the merge dedups on it. Placement: a `missing-requirement` has no code site, so
  its `path:L<lines>` is the spec's own (the path exactly as given to `--spec`), and the
  report files it under a `### <spec path>` header; the other three carry the code
  file they point at and the code's `L<lines>`. The report skeleton is unchanged — every `###` header is
  still a file path.
- **Requirements met are a `MET` block, never findings.** Close your output with a
  `MET` header and one line per met requirement, in spec order, so the reader can check
  each mapping:

  ```
  MET
  - L<spec lines> — "<short quote>" → `path:L<lines>`
  ```

  The short quote is the requirement's first dozen words or so, with `…` when cut: a met
  line only has to be recognisable, since nothing dedups on it. A requirement met by code
  the diff did not touch carries that code's `path:L<lines>` and ends `(already there)`.
  A requirement with a finding, or one the spec excludes or assigns elsewhere, is never a
  met line. After the block, write `N of M requirements met` (M counts the enumerated
  requirements the spec did not exclude, N the met lines), followed by
  `(focus: <codes>)` when a focus narrowed them. With nothing met, the block is the
  header and `- none`.
- **Three channels.** A claim about runtime behaviour you cannot settle by reading (a
  timeout fires, a retry happens, an ordering holds under load) is `(verify)`; you
  never run the code. When you cannot tell whether a requirement is partly implemented
  or implemented wrong — the PARTIAL-vs-WRONG line — it goes to `CANDIDATES` with both
  readings stated, not into the findings on a coin flip. A craft problem noticed on
  the way (a duplicated branch, a mechanism name, a missing guard clause) is a
  `HANDOFF` to the lens that owns it; this lens grades conformance only.

#### How to state a finding

```
`spec` · rule · severity · `path:L<lines>` — "<quoted spec line>" <what is missing/wrong> → <what would close it>
```

One example per rule, in the report's own placement:

```
### docs/export-spec.md
- `spec` · missing-requirement · high · L14 — "The export includes a `created_at` column in ISO-8601." nothing in the diff writes the column and a Grep for `created_at` under `src/export/` finds no writer → add the column to `buildExportRow` in `src/export/rows.ts`

### src/export/rows.ts
- `spec` · wrong-implementation · high · L41 — "Amounts are rendered in the account's currency." `formatAmount` hard-codes `'USD'` → pass `account.currency` into `formatAmount`
- `spec` · partial-requirement · medium · L58–L63 — "Rows are sorted by date, then by id for ties." the comparator orders by date only → add the id tiebreak to the comparator
- `spec` · scope-creep · medium · L80–L96 — "The export is written as CSV." no line asks for compression, yet the diff adds a `--gzip` flag and a compression path → drop it, or land it as its own change with its own spec line
```

A `scope-creep` finding quotes the requirement the extra behaviour attaches to, then
says what no line asked for.

### `spec` family

#### `missing-requirement` — a spec line nothing in the diff implements

The spec promised a behaviour and the change does not deliver it. This is the finding
the user passed `--spec` to get, so enumerate before you read code — a requirement you
never listed is one you cannot notice missing.

- **Flag** an enumerated requirement with no `path:line` in the diff that implements
  it, after a Grep of the repo also finds nothing that already does.
- **Suggested fix**: name the function or file the behaviour belongs in, as a clause.
- **Calibration → not a finding**: a requirement the spec marks out of scope, deferred,
  or optional; one the spec assigns to a different branch, task, phase or pull request
  than this change (a rollout table, a task split, "lands with the API change") —
  enumerate it as owned elsewhere, and when you cannot tell which part this change owns,
  it is a `CANDIDATE` naming both readings; one satisfied by code the diff did not need to touch (Grep before
  flagging); non-behavioural prose — motivation, background, a description of the
  current state. A requirement whose only evidence is runtime (a scheduled job that
  "runs nightly") is `(verify)`, not an assertion.

#### `wrong-implementation` — implemented, but contradicting the spec line

The requirement is addressed, and the code does something the spec line rules out — a
different value, a different condition, the opposite default. Worse than missing: the
change looks done.

- **Flag** a code site that maps to a requirement and contradicts it on a stated point
  — the status code, the limit, the currency, the condition under which the behaviour
  fires, the order of operations the spec fixes.
- **Suggested fix**: name the value, condition, or call that brings the site into line
  with the quoted spec text.
- **Calibration → not a finding**: a difference on a point the spec leaves open; an
  implementation stricter than the spec's stated minimum (validates more, rejects
  earlier); a naming difference with the same behaviour. If the site could equally be
  read as an incomplete implementation, it is the PARTIAL-vs-WRONG doubt —
  `CANDIDATES`, with both readings.

#### `partial-requirement` — a requirement only partly implemented

The requirement has several parts and the diff delivers some of them: the sort without
the tiebreak, the endpoint without its error branch, two of the three listed fields.

- **Flag** a requirement whose code site covers a subset of the behaviour the quoted
  line states, naming the missing part.
- **Suggested fix**: name the missing part and where it goes.
- **Calibration → not a finding**: a requirement the spec explicitly phases ("phase 2
  adds…"); a follow-up the diff names in a TODO the spec sanctions. A second part
  living in code the diff did not touch is met, not partial — Grep first.

#### `scope-creep` — behaviour in the diff no spec line asked for

The change ships behaviour the spec never mentioned: a new flag, an extra endpoint, a
side feature bolted onto the requirement. Unasked behaviour is unreviewed against any
intent, and it widens what the spec's author must now own.

- **Flag** an added behaviour — a user-visible option, a code path, a persisted field —
  that maps to no enumerated requirement, quoting the requirement it was attached to.
- **Suggested fix**: drop it, or split it into its own change with its own spec line.
- **Calibration → not a finding**: a refactor the requirement needs in order to land;
  tests, logging, or error handling around the requirement; a convention the project
  documents (the `<conventions>` note); a departure the user already approved where the
  review can read it — a decision recorded in the spec, a spec amendment in the same
  change, or the caller's brief — cleared in one line naming where the approval is
  written, and never raised again. An approval written outside the spec clears the code,
  not the spec: when the spec's own line still states what was replaced, raise
  `stale-spec` below. Craft problems in the added code are
  `HANDOFF`, never a reason to raise this rule.

#### `stale-spec` — a spec line an approved departure left behind

The code departs from the spec, and the departure is approved — by an ADR or amendment in
the change, or by the caller's brief — but the spec line itself was never updated. The
code is right; the spec now tells its next reader the old behaviour, and the active spec is
read by no other lens.

- **Flag** a spec line — a requirement, a decision row, a code sketch, an example — that
  states the mechanism, value or condition the approved departure replaced, quoting the
  spec line and naming where the approval is written.
- **Suggested fix**: update the spec line to the approved behaviour, or mark it superseded
  by the record that approved the change.
- **Calibration → not a finding**: a departure approved inside the spec itself (an
  amendment, a superseding decision row the spec carries); a spec the change marks frozen or
  archived; a departure on a point the spec leaves open — that is no departure at all.
