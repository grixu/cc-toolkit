# Fresh eval data for the decision suites

The gd3 round showed that more wording changes on the same dev sets will not settle whether Gemini Decision 2 can
replace v1. The next round needs data nothing was tuned on, and labels the owner has confirmed.

- [x] apply-decision: build a holdout from `/code-review:start-cr` sessions after 2026-11-16 in `local/holdout/`, with the existing extract scripts and annotate brief — 305 cases from 49 walk runs, 19 negatives; the decision model was live in 18 runs, which are scored apart; pushed to R2
- [x] story-gate: pick 20-25 owner PRs opened through `pr-open` after 2026-11-17 into `local/holdout3/`, build their states, and hand the owner a story/skip sheet — 25 PRs (12 with a story), waiting for the owner's labels
- [x] pr_risk: turn the V5 dev cohort into a set `fe-eval.mjs` can read, prove it with `--replay`, then run Gemini v1 + current, v2 + current and v2 + gd2 on it — view b cost: Jev 0.485, v1 0.478, v2 0.504, v2 + gd2 0.533
- [x] proof-signals, skill-choice, model-choice: a review sheet of about 100 agent labels, low confidence and arm disagreements first, for the owner to confirm — 105 items, 35 per suite, waiting for the owner
- [ ] R2: push the new sets with `pnpm eval:data` and commit an `eval-data.json` pin for each suite that lacks one — apply-decision done; the rest after the owner's labels, so R2 does not hold labels that are about to change
