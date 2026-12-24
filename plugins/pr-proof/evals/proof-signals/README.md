# Proof signals evaluation

This suite measures whether the five yes/no signals in `hooks/signals.ts` point at the proof a pull request really
needs: screenshots, a video, an API response or terminal output.

## Run it

From the repository root, with a Node version that strips TypeScript types:

```sh
node --test plugins/pr-proof/evals/proof-signals/metrics.test.mjs scripts/decision-eval.test.mjs
node plugins/pr-proof/evals/proof-signals/run.mjs --dry-run
node plugins/pr-proof/evals/proof-signals/run.mjs --backend gemini --model gemini-decision-1 --prompts current --tag gd1-current
node plugins/pr-proof/evals/proof-signals/run.mjs --backend gemini --model gemini-decision-2 --prompts current --tag gd2-current
node plugins/pr-proof/evals/proof-signals/run.mjs --backend gemini --model gemini-decision-2 --prompts gd2 --tag gd2-gd2
node plugins/pr-proof/evals/proof-signals/run.mjs --backend typesafe --prompts current --tag jev-current
node plugins/pr-proof/evals/proof-signals/metrics.mjs plugins/pr-proof/evals/.results/proof-signals/gd2-gd2/answers.jsonl
```

`--dry-run` builds every request, sends nothing and prints counts and sizes. A live run sends the cases to the model's
provider and reads `GEMINI_DECISIONS_API_KEY`, `GEMINI_API_KEY` or `TYPESAFE_API_KEY`. `--limit`, `--concurrency` and
`--data` do what they say. Each line of `answers.jsonl` holds the model, the prompt version and the SHA-256 of every
request body. `metrics.mjs` takes `--high-confidence` to score only the surest labels, and `--max-costly 0.1` to cap
the costly error when it tunes the cutoffs on dev; the default cap is what the current cutoffs reach there. Intervals are 95%
bootstraps over whole sessions.

## The data

The cases come from private sessions, so they live in the ignored `local/` directory and never in git. `pnpm eval:data pull
pr-proof/proof-signals` restores them from R2 at the tarball `eval-data.json` pins. Text was redacted by pattern for
credentials and e-mail addresses. `local/extract/` holds the labels and the scripts that rebuild the cases.

**The labels are not confirmed by the owner.** An agent read the evidence and wrote them. On 2026-12-17 four agent
reviewers (gpt-6.2-sol on Codex and omp, gpt-6.3-astra, GLM 5.4) checked 35 of them, low-confidence and disputed ones
first, and found none wrong.

There are 91 pull requests, read from git through the plugin's own diff helpers:

| Set | Pull requests | Session groups | Label |
|---|---|---|---|
| dev | 36 | 27 | the proof that was kept |
| holdout | 27 | 16 | the proof that was kept |
| `tuned_on` | 28 | 28 | an agent's reading of the diff, all low confidence |

The current questions were written against `tuned_on`, so it is reported apart and never tuned on. In dev and
holdout, `label_source` says where the label came from:

| `label_source` | Cases | Confidence | What happened |
|---|---|---|---|
| `approved` | 34 | high | the user approved the proof plan |
| `published` | 12 | low | proof was published and no answer to a plan was found |
| `subagent` | 9 | low | a subagent decided the plan |
| `user_changed` | 4 | 3 high, 1 low | the user added or removed a kind |
| `no_signal_shown` | 3 | high | the user decided without seeing signals |
| `overrule` | 1 | high | the decision went against the signals |

A kind whose need could not be settled is `null` and is not scored. Branches that share a session share a split.

## The metric

A unit is one kind of proof on one pull request.

- **Costly: needed proof missed.** The signal rejects the kind, or `no_behavior_change` suppresses it.
- **Cheap: unneeded proof suggested.** An uncertain signal goes to the user and is counted in its own column. Tuning
  treats each one like a wrong suggestion.

The baselines suggest every kind, nothing, or only terminal output.

## Known biases

- The user saw the signals before approving a plan, so an `approved` label leans towards the model that ran then.
  Only 8 cases (`user_changed`, `no_signal_shown` and `overrule`) are free of that or go against it.
- Only pull requests where the plugin ran are included, so changes that plainly need no proof are rare.
- `no_behavior_change` is true in only 3 dev and holdout cases, too few to tune its cutoff on its own.
- The base commit is the one that stood when the proof was made. A few diffs may differ from what the plugin saw.

## Results: moving to Jev 1.16 (2026-12-24)

Labels: the owner's (`local/owner/`), 36 dev pull requests (141 kinds, 28 needed) and the fresh set `fresh1` (21 pull requests
from proof manifests since 2026-12-17, 84 kinds, 12 needed). Blind PR 17 (docs only) is scored as needing no proof; the
owner had labelled it screenshots and did not confirm the change. The shipped cutoffs depend on it: with PR 17 as
screenshots, jv3 at the shipped cutoffs misses 1, and the rule refits Jev to 0.02/0.00 with suppression off (71–72
unneeded) and Gemini v1 to 51 unneeded. Cutoffs come from `local/models/cutoffs.mjs`, a rule
fixed before tuning: at most 20% of kinds uncertain, then fewest needed proofs missed, then fewest unneeded suggested.

| Arm | Dev missed / unneeded / uncertain | fresh1 missed / unneeded / uncertain |
|---|---|---|
| Jev 1.14, production questions, rule cutoffs (3 runs) | 0 / 44–45 / 26–29 | 2 / 30 / 16–17 |
| Jev 1.16, production questions (3 runs) | 0 / 52–55 / 27–29 | 2 / 30 / 13–15 |
| **Jev 1.16, jv3 (shipped), 0.38/0.02/0.7** (2 dev runs, 3 fresh1) | 0 / 38–40 / 28 | 2 / 22–23 / 7–8 |
| Gemini v1, production questions, **shipped**, 0.23/0.09/0.7 | 0 / 48 / 28 | 2 / 32 / 10 |
| Gemini v2, production questions | 0 / 56 / 26 | 3 / 27 / 11 |
| Gemini v2, gd5 (reworded + `effect_shown_locally`) | 1 / 49 / 28 | not scored |

- On fresh1 jv3 misses 2 of 12 like the bases, but not the same units (it misses one api proof 1.14 caught and catches
  another); its gain there is in unneeded suggestions only. One unit on fresh1 is 8.3 pp.
- jv3 was composed from round 1's answers on dev (jv1's screen, flow and endpoint wording, production terminal and
  no-behaviour questions), so its dev score is in-sample; fresh1 is its one out-of-sample check.
- Gemini v2 at the current wording ties v1 on dev misses (0) but suggests more (56 vs 48), and misses one more on fresh1
  (3 vs 2) and in gd4/gd5 on dev (1 vs 0), so Gemini stays on v1. Each gap is one unit. AUC over all kinds on the owner's
  dev labels: v1 0.733, v2 0.725, gd5 0.762; Jev 1.14 0.760–0.764, 1.16 0.742–0.747, jv3 0.779–0.784 (single runs; jv3 in-sample).
- A question about whether the effect can be shown locally helped little: 3 of 26 needed dev pull requests sat at p
  0.03–0.20 on it, which caps its cutoff; it cut unneeded suggestions by 4 (gd5 53→49, jv2 98→94), in-sample.
  A fixed rule "video replaces screenshots, a UI proof drops api and terminal" missed 7–10 of 28 needed proofs.
- Rule cutoffs trade misses for suggestions against the old production cutoffs 0.7/0.3: on dev, Jev 1.14 there missed
  3 and suggested 23–24 unneeded; Gemini v1 missed 6 and suggested 23. The tool now suggests at least one kind on 32–33 of
  36 dev pull requests (was 23–24), terminal most often.
- Margins to the nearest wrong-side kind are 0.01–0.02 on dev; one or two cases set each cutoff.
- Production requests match the eval's recorded hashes on 240 of 240 parts (`local/models/equivalence.mjs`; one jv3 dev run, jv3 fresh1, Gemini v1 dev and fresh1); all recorded runs together
  match 406 of 406.
