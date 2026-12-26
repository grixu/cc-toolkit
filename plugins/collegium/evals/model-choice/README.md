# Model choice evaluation

This suite compares the tier and effort `hooks/choose.ts` picks for a task with the tier the user chose or a blind panel
assigned.

**The labels are few, so read a small difference as a tie.** Dev has 51 labelled decisions, but 22 of them come from only
5 choices by the user; the last check had 26. On the check no new arm's gain in hits is clear of zero (95% paired
bootstrap: Gemini -7 to +9, Jev -3 to +9 across its runs).

## Result, 2026-12-26

Production asks `jev-1.16.0` with the wording of `prompts-jv2.mjs` and `gemini-decision-2` with that of
`prompts-gd6.mjs`, both in `hooks/choice-wording.ts`. Each cell is same tier / weaker than the label / stronger.

| Arm | Dev, 51 | Check, 26 |
|---|---|---|
| Jev 1.14, old wording, 3 runs | 18/0/33, 19/0/32, 17/0/34 | 11/0/15 each run |
| **Jev 1.16, jv2**, 3 runs | 39/2/10 each run | 13/2/11, 15/1/10, 12/2/12 |
| Gemini v1, old wording | 26/9/16 | 16/4/6 |
| **Gemini v2, gd6** | 43/2/6 | 17/2/7 |
| always high | 17/0/34 | 11/0/15 |
| always medium | 31/17/3 | 12/11/3 |

- **Jev missed its written limit on the check** (at most 1 weaker) in 2 of 3 runs. The owner accepted 2 of 26. Its tier
  changed between runs on 3 of the 26 tasks.
- **Gemini's lead on the check is one task:** 8 tasks only v2 gets right, 7 only v1 does.
- **The external review of a whole change moves to medium** (27 of 27 dev copies on both new arms; Jev 1.14 gave high to
  all 27). It counts as one decision in the table, and the check set has none.
- **Reviews through one easy lens mostly go to high** on the check: 4 of 4 with jv2, 3 of 4 with gd6. Gemini v1 sent none
  of them to high, so this is a step back for Gemini.
- **Neither new arm ever picked low,** so both miss all 6 low labels; Gemini v1 got 4 of them.
- Two check tasks that carry out a plan are labelled high, against the rule used on dev. Without them: gd6 16/1/7, v1
  14/4/6, jv2 12/1/11, 13/1/10, 11/1/12, Jev 1.14 9/0/15.
- Two decisions were changed after dev results were seen: carrying out an approved plan became medium (6 tasks of one
  session, high before), and Jev's limit went from 1.14's 0-1 weaker to 3 of 51. Under the old labels jv2 scored
  33/8/10.
- gd6 builds on gd3, whose writer had read old dev tasks, so its dev score is partly fitted.
- Unmeasured: effort (only its spread was looked at), and lists that mix several providers or models without a tier.

## Run it

From the repository root, with a Node version that strips TypeScript types:

```sh
node --test plugins/collegium/evals/model-choice/metrics.test.mjs scripts/decision-eval.test.mjs
node plugins/collegium/evals/model-choice/run.mjs --dry-run
node plugins/collegium/evals/model-choice/run.mjs --backend gemini --model gemini-decision-2 --prompts current --tag gd2-current
node plugins/collegium/evals/model-choice/run.mjs --backend typesafe --model jev-1.16.0 --prompts current --tag jev116-current
node plugins/collegium/evals/model-choice/metrics.mjs plugins/collegium/evals/.results/model-choice/gd2-current/answers.jsonl
```

`current` is the wording in `hooks/choice-wording.ts`. The `prompts-gd*` and `prompts-jv*` files reword the shared
questions production asked before that file existed, so rerunning one needs the older `hooks/choose.ts` next to the prompt file.

`--dry-run` builds every request, sends nothing and prints counts and sizes. A live run sends the cases to the model's
provider and reads `GEMINI_DECISIONS_API_KEY`, `GEMINI_API_KEY` or `TYPESAFE_API_KEY`. `--limit`, `--concurrency` and
`--data` do what they say. Each line of `answers.jsonl` holds the model, the prompt version and the SHA-256 of every
request body. `metrics.mjs` takes `--high-confidence` to score only the surest labels. Intervals are 95%
bootstraps over the user's choices.

## The data

The cases come from private sessions, so they live in the ignored `local/` directory and never in git. `pnpm eval:data
pull collegium/model-choice` restores them from R2 at the tarball `eval-data.json` pins. Text was redacted by pattern for
credentials and e-mail addresses. `local/extract/` holds the labels and the scripts that rebuild the cases.

**Most labels come from agents.** The first 85 tasks were labelled by an agent from what the user chose, then checked by
two agent panels and Fable. On 2026-12-26 Fable 5.2 and gpt-6.3-astra labelled 40 more tasks and 14 one-lens review
briefs without seeing any pick; the owner settled the 9 they split on, and set the external review and approved plans to
medium. The 40 tasks are split 20/20 by session, the briefs 8/6. The briefs were written for the eval, not recorded.

The first set has 85 tasks from 69 sessions, 57 in dev and 28 in a holdout spent on 2026-12-17:

| `label_source` | Tasks | Choices | Confidence | What happened |
|---|---|---|---|---|
| `user_named` | 15 | 5 | 13 high, 2 low | the user named a model for this work |
| `user_pinned_agent` | 15 | 2 | low | the user had pinned a model to the agent that did it |
| `inherited_default` | 15 | — | high | the agent ran on the session's model, because the pin did not exist yet |
| `nobody_changed` | 40 | — | low | the plugin picked and nobody objected |

A `nobody_changed` task has no label, because silence is not agreement and the pick was the plugin's own. Those tasks
only show how the picks spread. An `inherited_default` task has no label either: the cheapest-model pin
for the exploring agent was created on 2026-12-08, and earlier spawns ran on the session model. The labelled tiers were
14 high, 14 medium and 2 low before 6 moved from high to medium; 2 tasks also carry an effort.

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
