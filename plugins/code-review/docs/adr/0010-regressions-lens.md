# A `regressions` lens reads what the change removed and who calls what it modified

Status: accepted

Claude Code's built-in `/code-review` hunts bugs from three angles: a line-by-line read, a
removed-behaviour audit of the `-` side, and a cross-file trace of the callers of changed code.
Five of its six current angles land on our `correctness` lens, which reads only the `+` side of
the changed files. `scripts/get_changes.py` also dropped deleted files, so a deleted guard module
reached no lens.

We compared our `/start-cr` runs on three PRs in one private repository with
the built-in's findings on the same PRs, 21 findings in all. We flagged 3, a lens raised and then
cleared 6, the merge dropped 4, and 8 were missed. In the categories this lens targets, callers of
changed code and removed behaviour, we flagged 1 of 6 findings:

| finding | what happened in our run |
|---|---|
| an unchanged `RouterView` never remounts the new page on an organization switch | `correctness` cleared it as "matching the existing pattern" |
| a swapped callee turned an upstream 5xx into a 404 | `correctness` compared the new path with the wrong old helper |
| `new URL(config.url)` throws for a relative URL in any consumer of a shared client | cleared on the generated client alone |
| the local stack lost its only path | cleared on a decision record that did not name that path |
| `GET /flags` still returns the removed flag | flagged (`coherence`) |
| a test helper lost its last caller | missed |

The author later changed code near two of the four we cleared, the relative URL and the local stack; the replay below shows the first claim does not hold.

**A lens of its own.** ADR 0003 gives a family its own lens when it needs evidence no existing lens
reads. This one reads the `-` side as behaviour and one hop of unchanged callers. Folded into
`correctness`, that scanner would run three reading modes (the `+` side, the `-` side, the callers)
in one pass. That is what the built-in keeps apart, and at about 3,300 words it would be the
largest bug lens. The cost is one more scanner per `/start-cr` run, about $1.4–1.5 at ADR 0003's
figure. The lens is inactive when every file in the change was added, since a new file has no
removed lines and no existing callers.

**Two rules.** `dropped-behaviour` covers a guarantee the removed lines held and the new code does
not re-establish. `caller-break` covers an unchanged call site, consumer or producer that a
modified symbol now breaks. Both are `high`, never `nit`.

**Bounded reads.** Callers are read one hop out, by Grep on each modified symbol. Past 15 matches
for one symbol, the 15 nearest the change are judged and the rest are marked `(verify)`.

**Calibration aimed at the observed clearances.**
- The same pattern elsewhere does not clear a site.
- A finding quotes the removed line itself, not an older function that looks similar.
- A decision clears a removal only when it names the removed behaviour.

**Boundaries.**
- A call site inside the diff stays `correctness` · contract-mismatch.
- A removed authorization check stays `security` · access-widening.
- A sibling list that misses a new member stays `coherence` · incomplete-propagation.
- An untyped contract file stays `coherence` · contract-drift.
- A test left behind stays `tests` · obsolete-test. The tests lens now also Greps for test helpers
  that a removed line was the last to call.
- A production helper left without callers is `simplicity` · dead-code, because nothing misbehaves.

**Deleted files are in scope.** `get_changes.py` lists them with status `D`. A deleted file has
only removed lines, so it goes to the lenses whose rules judge a removal:
- `regressions`: a guard the deleted file enforced, and callers that still import it;
- `tests`: a deleted test of live behaviour, and tests the deleted code leaves behind;
- `coherence`: docs, config and indexes that still name the file;
- `security`: a deleted middleware, guard or policy that widens access;
- `spec`: a requirement the spec keeps that only the deleted file delivered.

Every other lens judges added lines (a defect, a cost or excess in new code), and a deleted file
has none. `correctness` would only see the broken callers, which `regressions` · caller-break
owns. `hookify` stays out because a hook fires on Edit and Write, and deleting a file takes
neither (`rules/hookify.md`). This split comes from the rule text: no replayed case depended on a
deleted file, and eval-60 checks only the routing.

**Out of scope.** These stay unbuilt:
- an effort dial;
- a post-merge gap sweep;
- a verifier agent per candidate;
- a finding floor or cap.

The built-in uses all of them, but none of them has a case in the data.

## Measured

**Lens replay.** `regressions`, `correctness`, `performance` and `simplicity-types` ran three
times each at the exact heads of the three PRs; the outputs were judged blind against the 21
findings. Of the six lens targets:
- **The swapped callee and the region collision** are now findings in 2 of 3 trials. Before,
  both were cleared.
- **The unbounded fan-out** is a `CANDIDATE` in 3 of 3, since the vendor's rate limit is not in
  the repository.
- **The relative-URL claim was the built-in's mistake.** With the shared-instance bullet, the lens
  Greps the instance's importers, finds one consumer whose URLs are all absolute, and clears it
  with that evidence in 3 of 3.
- **The local stack's lost path** is cleared in every trial. The decision record names that loss
  on purpose, which is what the intent rule asks for.
- **The orphaned test helper** was raised in no trial. The repository's own rules document it as
  the helper future tests should use, so we leave it.

No new-rule finding was invalid, and two were debatable. The new lenses add about 1.7 bullets per
PR or fewer.

**Merge rerun.** Our original lens outputs were merged again four times per PR under the
quoted-refutation verdict. The unreachable Retry column and the self-contradicting spec now reach
the report in 4 of 4 trials; before, both sat in `Not flagged`. The cold-start client race is still
refuted, with a quote: it is duplicate work, not a wrong result. No new bullet was invalid. Report
size grew by 1 to 1.5 bullets per PR, and more bullets carry the unconfirmed marker.

**Fixtures.** eval-56 to eval-60 cover a dropped guard, a swapped callee, a broken unchanged caller,
the calibration side, wrong-value, unbounded fan-out and deleted-file routing.
