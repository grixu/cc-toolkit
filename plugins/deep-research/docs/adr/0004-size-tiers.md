# The panel picks a size tier, and the planner settles a split

Status: accepted

## Context

Questions differ in breadth. "What is the current LTS of Node.js" needs three sources and one round. "Compare managed Kubernetes across five clouds" needs a dozen sub-questions and several rounds. A fixed pipeline either wastes time on the first or cuts the second short. Asking the user to choose a size on every run would undo the point of a one-command skill.

## Decision

**Three tiers, set in code.** The constants live in `SIZES` in `workflows/deep-research.js`:

| | small | medium | large |
|---|---|---|---|
| Sub-questions | 1–3 | 4–6 | 7–12 |
| Rounds | 1 | 2 | 3 |
| Closing (gap) rounds | 1 | 1 | 1 |
| Retrievers per round | 3 | 5 | 8 |
| Fetches per retriever | 6 | 10 | 12 |
| Refuters per disputed critical claim | 1 | 1 | 3 |

The fetch budget is retrievers × fetches × (rounds + closing rounds). A run also stops when the gate passes, when no gap is left that another search could close, when the fetch budget is spent, or when the token reserve for the writer (40,000 tokens) is about to be spent. `maxRounds`, `fetchBudget` and `callBudget` args can only tighten these limits.

**The size comes from the panel, not from an LLM and not from the user.** The workflow asks the panel one `choice` question, "How many separate sub-questions does the answer to this research question need?", with each tier given as a sub-question count: small 1–3 on one narrow subject, medium 4–6 (or a few points researched across several products, vendors or organisations), large 7–12 grouped into sections. The criteria define a sub-question as one point to investigate, so the same point checked for several items counts once. The first wording sent any comparison of 4 or more options to large and over-sized 8 of the 24 eval questions; this one over-sizes 5, scored 9 against 7 on a 12-question holdout, and never under-sized.

**The planner settles a split.** When the backends pick different sizes, the mod returns `undecided` with both picks, and the planner, which lists the sub-questions anyway, picks one of the two sizes; a pick outside them falls back to the larger one. On the 24 eval questions every split that the earlier larger-size rule settled over-sized the run (3 of 3 on the first wording, 4 of 4 on the current one). This applies only with both keys: with one, its pick stands and there is no split.

**Overrides and fallbacks.**

- `--size` sets the size and skips the panel's choice.
- With no panel, the planner proposes a size, and the report's method block says who picked it.
- An extension run keeps the report's language. The panel sizes the follow-up question on its own, capped at the report's size, since a follow-up is often one narrow question; without a panel it keeps the report's size.

**The tier also sets how hard disputed claims are checked.** At every size an agreeing panel verdict is final, critical claim or not; only what the panel could not settle, and a quote code could not check, goes to refuters. A critical claim (digits, prices, dates, security words) that does go to refuters gets three on large, which take a majority. Sending every critical claim to refuters was dropped after the 2026-12-22 milestone: the pattern matches any digit, so 78–86% of claims were critical and the panel spared almost no refuter calls.

**An agent-call budget overrides the tier.** The workflow runtime stops a script at 1,000 `agent()` calls, and two large runs ended there with no report: about 300 claims a round, three refuters for each critical one. The run now counts its calls and plans each round against 800, keeping back the calls the gate, the later rounds and the writing of the report need. When a round's claims do not fit, it steps down in a fixed order and records each step in the method block: (1) merge near-duplicate claims and cap claims per sub-question by trust tier (10 primary, 5 reputable-secondary, 2 community), (2) one refuter for a critical claim, (3) no closing round, (4) the claims of lowest trust left unchecked. Steps 2 to 4 are decided after the panel has answered, on the refuter calls actually needed. In practice three refuters survive only on a large run with few claims. The panel's support questions travel eight to a courier agent, still one claim per `research_judge` call.

## Consequences

- One command covers a narrow question and a broad survey. The user sees the size picked, and whether it was a split, in the run's summary and in "Confidence & method".
- The constants are in one place, so the calibration and model sweeps can test other values without changing the steps.
- Time and cost targets (about 10, 25 and 60 minutes) are proposals until the first milestone run measures them.
- A question the panel under-reads is still caught: the gate opens gap rounds, and the closing round exists for that.
- Sizing costs one panel call, not a planner turn.

## Considered options

- **Ask the user.** Rejected: one more question on every run, and the user often cannot tell how broad a topic is until the sub-questions exist.
- **Let the planner LLM choose.** Kept only as the no-panel fallback: it sizes its own plan, and the panel's choice is a second opinion from different models.
- **A fixed breadth × depth tree.** Rejected: it does not react to gaps. The gate and the gap rounds do.
- **Take the larger size on a split.** Replaced: it over-sized every split on the eval set, and over-sizing costs about $20–50 a run.
- **Take the smaller size on a split.** Rejected: under-sizing loses coverage the reader cannot see.
