# Claims are scored by a panel of two decision models, one claim per call

Status: accepted

## Context

A deep-research report is only as good as its claims. The comparison runs behind the plan showed the difference: the approaches that verified each claim against its own quote were the most accurate, and the one without verification printed dead links and a cut-off report. Verification has to be cheap enough to run on every claim, repeatable, and calibrated: a score that can be compared with a threshold, not a model's prose.

Two decision models answer a question with a probability (binary), a level (scale) or a pick (choice): TypeSafe Jev and Gemini Decision. They cost less per call than an agent turn and return numbers, so a cutoff can be tuned on labelled claims. Gemini reads the criteria in the question literally, and Jev is looser, so one cutoff would not suit both.

ADR 0001 settled how the workflow reaches them: the mod tool `research_judge`, called through the thin `judge-caller` agent.

## Decision

**A panel of two, and the tool returns a verdict, not a pass mark.** `research_judge` takes `{kind, input, question, claim_id}` with `kind` one of `size`, `support`, `coverage`, `completeness`, `consistency`. It asks every backend that has a key, at most 4 requests at a time per backend, and returns each backend's answer, a `verdict` and a `decision`:

| Verdict | Meaning | Decision |
|---|---|---|
| `agree` | Both outside the band, same side | `accepted` or `rejected` (for `support` only `accepted`: see the cutoffs) |
| `disagree` | Both outside the band, opposite sides | `undecided` (for a size choice, the planner then picks one of the two sizes) |
| `band` | At least one score inside the uncertainty band | `undecided` |
| `single` | One backend answered | `accepted` or `rejected` outside its `singleBand`, else `undecided` |
| `none` | No backend answered | `undecided` |

**One claim per call.** Each call carries one claim, its quote with the text around it, and questions about that claim only. Claims are not batched: mixed context makes the answers worse, and Gemini's 262,144-token cap cannot be hit by one claim. The number of calls grows with the number of claims; that cost is accepted. The mod caps concurrency, and the run reports the calls it made. Only the text around the quote is cut when a page is huge, never the claim or the quote.

**Cutoffs per backend and per kind.** Each backend has its own `{center, band, singleBand}` in `THRESHOLDS` (`hooks/panel.ts`). A score at or above `center + band` accepts, at or below `center - band` rejects, and between is the band; `singleBand` replaces `band` when a backend answers alone, because nobody checks it (wider for Gemini on `support`, equal to `band` for TypeSafe). A scale answer is read as its expected level divided by the top level, so it meets the same cutoffs. Kinds without labelled data start at 0.5 with a band of 0.15 (0.25 alone). The `support` cutoffs are calibrated on 216 labelled claims, apart for each backend, and set so that support can accept but never reject: a true claim whose quote needs arithmetic or another page scores near zero like a false one, so a low score sends the claim to refuters; the calibration step tunes the rest on a dev split and checks once on a holdout.

**Where the panel decides and where an agent does.**

- `support` (does the quote directly support the claim): `accepted` with the quote found on the page keeps the claim, critical or not, and an agreeing `rejected` drops it. Anything else goes to refuters; with the current cutoffs `support` never returns `rejected`.
- `coverage` (do the verified claims meet a sub-question's closing criterion) and `completeness` (a scale for the whole answer): the panel's answer decides the gate. When the panel gives none, an agent answers in its place and the report says so.
- `consistency` (does the summary contradict the findings): an undecided answer becomes a note in the report.
- `size`: see ADR 0004.

**Fallbacks.**

- One key: a panel of one, with `singleBand`.
- No key, or the tool is not loaded: `panel: false`. Refuters check every claim, and "Confidence & method" says "no panel". The tool is still registered with no key; it answers `verdict: none`, which sends the workflow to its refuters.
- A call that fails counts as `none`. A call the tool refuses because the courier dropped or reshaped an argument ("`question.text` is required") is sent once more alone, in a new courier; refused again, it is `unscored`. The panel is given up for the run only when its first calls all come back so; a courier that returns a verdict the tool could not produce is marked `unscored`, never guessed.

**The decision code is shared, not forked.** `hooks/decision.ts` and `hooks/providers/*` are byte-identical copies of the files other plugins in this repository carry. Only `panel.ts` and `register.ts` are this plugin's.

**Logging.** Every call appends the claim id, the backends' answers, the verdict and timings to `~/.cache/deep-research/compare.jsonl`. It holds no page text.

## Consequences

- Claim scores come from calibrated models, not from an LLM's say-so, and each cutoff can move without touching the workflow.
- The panel is a filter, not a proof: it reads a quote, not the web. That is why disputed claims, and claims whose quote code could not check, still go to refuters with "refuted" as the default.
- Page excerpts leave the machine for two more APIs. The README and the docs page say so, and the keys are optional.
- Providers do not report cost per call. The tool returns `input_chars`, and the report states the number of calls instead of a price.
- Support calls travel eight to a courier agent (ADR 0001), each still its own `research_judge` call with one claim, so a round of 300 claims costs about 38 agent calls instead of 300. An answer is matched to its call by the id, kind and input length the tool echoes, and a call whose answer is missing is asked again alone. The other kinds keep one courier per call.
- Cutoffs for kinds with no labelled data are starting values until the calibration step has run.

## Considered options

- **Verify every claim with an LLM only.** Rejected: a refuter turn costs more than a panel call, and its answer is prose, not a score a threshold can act on. Refuters stay for the claims the panel cannot settle.
- **One shared cutoff.** Rejected: the two backends read criteria differently, and a shared number would be right for one and wrong for the other.
- **Batch several claims per call.** Rejected: mixed context lowered answer quality, and one oversized batch could hit the token cap.
- **A single backend.** Kept as the fallback; as the design it has no second reader to disagree with.
