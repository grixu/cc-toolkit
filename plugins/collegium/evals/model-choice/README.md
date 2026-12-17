# Model choice evaluation

This suite compares the tier and effort `hooks/choose.ts` picks for a task with what the user chose for the same work.

**The labels are too few to rank models or prompts.** 30 tasks carry a label, but they come from only 7 separate
choices by the user. Use the suite to spot a large shift between two arms, not to pick a winner.

## Run it

From the repository root, with a Node version that strips TypeScript types:

```sh
node --test plugins/collegium/evals/model-choice/metrics.test.mjs scripts/decision-eval.test.mjs
node plugins/collegium/evals/model-choice/run.mjs --dry-run
node plugins/collegium/evals/model-choice/run.mjs --backend gemini --model gemini-decision-1 --prompts current --tag gd1-current
node plugins/collegium/evals/model-choice/run.mjs --backend gemini --model gemini-decision-2 --prompts current --tag gd2-current
node plugins/collegium/evals/model-choice/run.mjs --backend gemini --model gemini-decision-2 --prompts gd2 --tag gd2-gd2
node plugins/collegium/evals/model-choice/run.mjs --backend typesafe --prompts current --tag jev-current
node plugins/collegium/evals/model-choice/metrics.mjs plugins/collegium/evals/.results/model-choice/gd2-gd2/answers.jsonl
```

`--dry-run` builds every request, sends nothing and prints counts and sizes. A live run sends the cases to the model's
provider and reads `GEMINI_DECISIONS_API_KEY`, `GEMINI_API_KEY` or `TYPESAFE_API_KEY`. `--limit`, `--concurrency` and
`--data` do what they say. Each line of `answers.jsonl` holds the model, the prompt version and the SHA-256 of every
request body. `metrics.mjs` takes `--high-confidence` to score only the surest labels. Intervals are 95%
bootstraps over the user's choices.

## The data

The cases come from private sessions, so they live in the ignored `local/` directory and never in git. `pnpm eval:data
pull collegium/model-choice` restores them from R2 at the tarball `eval-data.json` pins. Text was redacted by pattern for
credentials and e-mail addresses. `local/extract/` holds the labels and the scripts that rebuild the cases.

**The labels are not confirmed by the owner.** An agent read the evidence and wrote them. Labels were checked on 2026-12-17 by two agent panels (gpt-6.2-sol on Codex and omp, then gpt-6.3-astra and GLM 5.4); a Fable subagent settled the items they split on, reading the cases and both sides' reasons. The owner has not reviewed them.

There are 85 tasks from 69 sessions, 57 in dev and 28 in holdout:

| `label_source` | Tasks | Choices | Confidence | What happened |
|---|---|---|---|---|
| `user_named` | 15 | 5 | 13 high, 2 low | the user named a model for this work |
| `user_pinned_agent` | 15 | 2 | low | the user had pinned a model to the agent that did it |
| `inherited_default` | 15 | — | high | the agent ran on the session's model, because the pin did not exist yet |
| `nobody_changed` | 40 | — | low | the plugin picked and nobody objected |

A `nobody_changed` task has no label, because silence is not agreement and the pick was the plugin's own. Those tasks
only show how the picks spread. An `inherited_default` task has no label either: the cheapest-model pin
for the exploring agent was created on 2026-12-08, and earlier spawns ran on the session model. The labelled tiers are
14 high, 14 medium and 2 low; 2 tasks also carry an effort.

`local/palettes.json` holds the Codex models and the user's tiers at collection time. Every task is asked against it,
because the palette of the day was not recorded.

## The metric

- **Costly: weaker than chosen.** The task goes to a tier below the one the user chose.
- **Cheap: stronger than chosen.** That only costs money.

Production takes the most probable option, so there is no cutoff to tune. The baselines always pick one tier.

## Known biases

- Split is by session, but the two pinned choices occur in both dev and holdout, so holdout is not independent.
- Most labelled tasks were agent launches, not collegium calls. Their text was written for a subagent.
- A pinned model was chosen for a kind of work, not for each task, so a single task may not have needed it.
- The user mostly chose among Claude models. They were mapped onto the three tiers by strength.
