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
