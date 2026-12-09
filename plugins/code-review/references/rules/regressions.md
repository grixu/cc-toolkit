# Regressions — rules for the regressions lens

Full rule text for the `regressions` scanner (part of the `code-review` plugin). Read
this whole file before judging. When two rules touch the same code, the
most-specific finding wins.

This lens asks one question of the change: **what worked before it, and does not now?**
`correctness` judges whether the new code does what it means to do; this lens reads the
other two sides of the change, the lines it removed and the unchanged code that relies on
what it modified. A finding names what the old code guaranteed, the input that now gets a
different result, and where.

Report what you find; the filter runs after. Judge each site against the rules,
then against that rule's own calibration paragraph — the look-alike that is *not* a
violation. A site the calibration clears is a non-finding. A site you cannot settle
either way belongs in `CANDIDATES`, not in the bin: whoever merges the review
decides it with everything in view, and a rejected candidate costs one line in
`Not flagged` — an unreported one costs the finding.

**A suggested fix is one clause, never a code block.** Name the guard, the mapping or
the call site — "keep the 5xx arm `getAccountSettings` had", "key the `RouterView` on
the organization id", "pass the new `currency` argument at `checkout.ts`".

Each finding gets one **family**, one **rule**, and one **severity**. Severity here is
exactly one of `high` or `medium` — never `nit`, never `low`, never a number: behaviour
that stopped working is never cosmetic. The orchestrator re-grades centrally against the
master table, so your severity is a first pass.

## Contents
- `regressions` — dropped-behaviour, caller-break

Every rule below carries its **Flag** conditions, a **Suggested fix**, and a
**Calibration** paragraph naming the look-alike that is *not* a violation.

| family | rule | what it catches | severity |
|--------|------|-----------------|----------|
| `regressions` | dropped-behaviour | a guard, validation, error path or status, supported input shape, side effect or default the removed lines enforced and the new code does not re-establish | high |
| `regressions` | caller-break      | an unchanged call site, consumer or producer of a symbol the change modified now misbehaves: a new precondition, a changed return shape or meaning, a new throw, changed arity or default, a lifecycle the caller does not provide | high |

### Read the old side — the discipline for the whole lens

- **The `-` lines are the evidence.** For every hunk, read what it removed before what it
  added. A removed line that rejected an input, mapped an error, defaulted a value, emitted
  an event or wrote a record is a guarantee; find where the `+` side, or the code it now
  calls, provides it again. Quote the removed line itself, never an older function that
  looks similar: one review cleared a dropped 5xx mapping by comparing the new path with a
  helper the change did not touch.
- **A replaced call is a removed behaviour.** When the change swaps one callee for another
  (`getAccountSettings` for `fetchAccount`, a direct query for a repository method), open
  both and compare what each does with errors, empty results and missing records. The
  caller now gets the new callee's behaviour on every input.
- **A deleted file is all `-` side.** Read it through `git diff <diff_args> -- <path>` and
  ask what it enforced and who imported it; its `L<lines>` are lines of the base version.
- **Callers are read one hop, by protocol.** For each function, method, exported symbol,
  component prop or route the change modifies — signature, return value, thrown errors,
  defaults, side effects or lifecycle — `Grep` its name across the repository, or
  `git grep` from `Bash` where that tool is not handed to sub-agents, and open each match
  at the matched lines only. No transitive crawl, no repo listing, no `find`. Past 15
  matches for one symbol, judge the 15 nearest the change (the same package first) and
  mark the rest `(verify)` in one line. A fact beyond the hop is `(verify)`.
- **A shared instance's hook has every importer as its caller.** An interceptor, middleware,
  plugin or default added to a module-level client, router or store runs for every module
  that imports that instance, not only the path the change was written for. `Grep` the
  instance's importers and judge the hook against the inputs each one sends: a relative URL,
  a missing header, a request the new code never expected.
- **A finding names the input and the outcome**, on both sides: the input, what the old code
  did with it, what the new code does. "Might break callers" is never a finding.
- **The same pattern elsewhere does not clear a site.** An existing component that also
  loads once, or another handler that also maps every error to 404, shows the pattern is
  common, not that this change is safe: the question is whether this change's callers, on
  this change's inputs, still get what they got before.
- **Intent clears, when it names the behaviour.** A removal the spec, the PR's stated
  purpose, a decision document, or a test in the change makes on purpose is not a finding,
  but only when that source names the removed behaviour itself. A decision about something
  nearby ("local dev cannot reach the hosts") does not clear the loss of a path nobody
  mentioned; that is a `CANDIDATE` naming the decision.

#### How to state a finding

```
`regressions` · rule · severity · `path:L<lines>` — <what the old code guaranteed, the input that now gets a different result, and that result> → <the fix, as a clause>
```

The location slot holds one `path:L<lines>`: the unchanged site for `caller-break`, and for
`dropped-behaviour` the head line where the hunk removed the code (the first line after the
removal, or the line that replaced it). Only a deleted file cites base lines, since it has no
head. The removed code itself is quoted in the body, and the other side goes in the body too,
never as a second location.

- `` `regressions` · dropped-behaviour · high · `src/reports/context.ts:L42` — the removed `getAccountSettings` call let an upstream 5xx or timeout through as a 502; `fetchAccount` maps every failure to `NotFoundException`, so an upstream outage now reads as a missing account (404) → map `fetchAccount`'s non-404 failures to the 502 the old path returned ``
- `` `regressions` · caller-break · high · `src/layouts/AppLayout.vue:L18` — the new `UsageReport.vue:L30` reads `organizationId` once on mount, and this unchanged `RouterView` has no `key`, so switching organization keeps the old organization's data on screen → key the `RouterView` on the organization id, or watch `organizationId` in the page ``

### `regressions` family

#### `dropped-behaviour` — a guarantee the removed lines held

- **Flag** when the removed lines enforced something the new code does not re-establish,
  for an input that still reaches it: a guard or validation that rejected an input; an
  error path, status code or error type a caller or client relies on; an input shape the
  old code accepted (any iterable, an empty string, a missing optional field); a side
  effect (an audit row, an event, a cache invalidation, a metric); a default value. This
  includes moved or extracted code that lost a guard on the way, a replaced callee that
  handles errors or empty results differently, a deleted file whose check nothing else
  performs, and a removed environment, profile or configuration path that a documented
  workflow still uses.
- **Suggested fix**: name the guard, mapping, shape or side effect to restore, and where.
- **Calibration → not a finding**: a removal the spec, the PR's stated purpose, a decision
  document or a test in the change makes on purpose, naming that behaviour; a guard moved one
  layer up and still read on every path to this code (read that layer); behaviour only dead
  code reached (show it unreachable). A removed or weakened authorization check is `security`
  · access-widening; a test left behind by deleted code is `tests` · obsolete-test; production
  code the change left without callers is `simplicity` · dead-code — `HANDOFF` each.

#### `caller-break` — unchanged code the change broke

- **Flag** when an unchanged call site, consumer or producer of a modified symbol now
  misbehaves on an input it can pass: the symbol gained a precondition the caller does not
  meet; its return value changed shape or meaning (a nullable result, a unit, an index vs a
  count) and the caller reads it the old way; it throws where it returned; its arity or a
  default changed under a positional or defaulted call; it now relies on a lifecycle the
  caller does not provide (a remount, an initialised store, an ordering); or an unchanged
  producer still emits what the changed consumer stopped accepting, or a removed key the
  changed contract dropped. The finding cites both sides: the changed line and the unchanged
  site.
- **A new child is not exempt.** New code mounted under an unchanged parent (a layout, a
  router outlet, a provider, a scheduler) is the parent's consumer: when it relies on a
  lifecycle the parent does not give it — it loads once, and the parent keeps it mounted
  across a parameter or organisation change — that is `caller-break` on the parent's line,
  even though the child has no prior behaviour. When you cannot settle whether the parent
  remounts it, raise a `CANDIDATE` naming the parent's line; never drop it as "not
  established".
- **Suggested fix**: name the call site to update, or the compatibility the changed symbol
  should keep.
- **Calibration → not a finding**: a site the type checker already fails, since the build
  stops it; a call site inside the diff, which is `correctness` · contract-mismatch; a caller
  whose inputs never reach the changed behaviour (read the caller's own guard); a consumer of
  an untyped contract file — YAML, proto, SDL, another service — which is `coherence` ·
  contract-drift; a sibling list that misses a new member, which is `coherence` ·
  incomplete-propagation — `HANDOFF` each. A second hop is `(verify)`.
