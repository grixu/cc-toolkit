# Skill choice evaluation

This suite measures whether the policy in `hooks/policy.ts` suggests the skill a request turned out to use, and stays
silent when it used none.

## Run it

From the repository root, with a Node version that strips TypeScript types:

```sh
node --test plugins/jev-skill-suggestion/evals/skill-choice/metrics.test.mjs scripts/decision-eval.test.mjs
node plugins/jev-skill-suggestion/evals/skill-choice/run.mjs --dry-run
node plugins/jev-skill-suggestion/evals/skill-choice/run.mjs --backend gemini --model gemini-decision-1 --prompts current --tag gd1-current
node plugins/jev-skill-suggestion/evals/skill-choice/run.mjs --backend gemini --model gemini-decision-2 --prompts current --tag gd2-current
node plugins/jev-skill-suggestion/evals/skill-choice/run.mjs --backend gemini --model gemini-decision-2 --prompts gd2 --tag gd2-gd2
node plugins/jev-skill-suggestion/evals/skill-choice/run.mjs --backend typesafe --prompts current --tag jev-current
node plugins/jev-skill-suggestion/evals/skill-choice/metrics.mjs plugins/jev-skill-suggestion/evals/.results/skill-choice/gd2-gd2/answers.jsonl
```

`--dry-run` builds every request, sends nothing and prints counts and sizes. A live run sends the cases to the model's
provider and reads `GEMINI_DECISIONS_API_KEY`, `GEMINI_API_KEY` or `TYPESAFE_API_KEY`. `--limit`, `--concurrency` and
`--data` do what they say. Each line of `answers.jsonl` holds the model, the prompt version and the SHA-256 of every
request body. `metrics.mjs` takes `--high-confidence` to score only the surest labels, and `--max-costly 0.1` to cap
the costly error when it tunes the cutoffs on dev; the default cap is what the current cutoffs reach there. Intervals are 95%
bootstraps over whole sessions.

The runner asks both of production's requests: the ranking with its three gate questions, then one `fits` question per
shortlisted skill. It asks the second even when the gate would stop production, so the gate's cutoff can be moved
afterwards. A live run therefore costs more than production would.

## The data

The cases come from private sessions, so they live in the ignored `local/` directory and never in git. `pnpm eval:data pull
jev-skill-suggestion/skill-choice` restores them from R2 at the tarball `eval-data.json` pins. Text was redacted by pattern for
credentials and e-mail addresses. `local/extract/` holds the labels and the scripts that rebuild the cases.

**The labels in `local/cases*.jsonl` are not confirmed by the owner;** the model move of 2026-12-24 scores against `local/owner/` instead (below). An agent read the evidence and wrote them. Labels were checked on 2026-12-17 by two agent panels (gpt-6.2-sol on Codex and omp, then gpt-6.3-astra and GLM 5.4); a Fable subagent settled the items they split on, reading the cases and both sides' reasons. The owner has not reviewed them. A label holds the skills the session loaded for the request; a skill that only fits the request counts when the session shows it was missed.

There are 121 prompts from 121 sessions, 74 in dev and 47 in holdout. 87 come from sessions where the plugin ran and 34
from others.

| `label_source` | Prompts | Confidence | What happened |
|---|---|---|---|
| `none_loaded` | 60 | 54 high, 6 low | no skill was used, and reading the session showed none was needed |
| `assistant_loaded` | 36 | 26 high, 10 low | the assistant loaded the skill for this request |
| `user_named` | 25 | 23 high, 2 low | the user named or invoked the skill |

30 of the 36 `assistant_loaded` prompts are circular: the plugin's hook had named the skill for that turn before it was
loaded. `metrics.mjs` leaves them out, so 91 are scored, and only 6 scored prompts rest on an unprompted load. The
labels cover 37 different skills, 27 of them in scored prompts.

## The metric

- **Costly: a wrong skill is suggested**, whether the request needed another one or none. Both parts are also shown apart.
- **Cheap: a needed skill is not suggested.**

The baselines never suggest, or always suggest the top of the ranking. The report also gives how often the needed skill
reached the shortlist, which no cutoff can repair.

## Model move to Jev 1.16 and Gemini Decision 2 (2026-12-24)

Plan: `.ai/plans/skill-choice-models.md`; every run and number: `local/models/RUNS.md`.

**Labels.** The owner re-defined a needed skill as one that fits the prompt read on its own (it names or invokes the skill, or asks for the task or a step the skill does), whether or not the session loaded it. The owner labelled 20 dev prompts blind; gpt-6.3-astra (Codex) and Fable 5.2 labelled the rest of dev, the holdout and `fresh1` (40 prompts from sessions after 2026-12-17) from the full catalogue, and the owner settled their splits. A suggestion outside the label is not wrong by default: the owner ruled each one, pooled over all arms (`local/models/adjudicated.json`). The labels are in `local/owner/cases.{dev,holdout,fresh1}.jsonl`; the circular-prompt filter does not apply to them.

**Scoring.** `local/models/cutoffs.mjs` fits a backend's gate and fits cutoffs by the plan's pre-registered rule (fewest wrong suggestions at a suggestion rate no lower than the old model's, then a 0.05 margin) and reports leave-one-prompt-out. `local/models/equivalence.mjs` rebuilds each request with `hooks/policy.ts` and matches it against the hashes a run recorded.

**Result.**
- Jev 1.16 on production's questions lost to 1.14 (dev LOO 67 right with 11 wrong against 78 with 2). Its `fits` gave about 0.85 to skills that only share a topic with the request, and the gate questions were near chance (AUC 0.58–0.62 on both versions); the needed skill was on the shortlist in 132 of 138 needed units, so the work was in the questions.
- Jev's own wording (`prompts-jv3.mjs`: `fits` asks whether the request wants the job the skill does; one gate question per kind of need) reached 79 right with 2 wrong on dev (fitted, parity with 1.14; a retest gave 78 with 1). On the holdout, at frozen cutoffs 0.08/0.91, it suggested 56 times over three runs of 47 prompts: 47 right, 9 wrong, against Jev 1.14's 36 right and 12 wrong. Neither lead is significant (prompt bootstrap: right +11, 95% CI −7 to +27; wrong −3, −17 to +10), and both exceed the 10% wrong bar; the owner kept 1.16. The Gateway gets Jev's wording and thresholds without a run of its own.
- Gemini Decision 2 on production's questions met the bar on dev at 0.63/0.76 (LOO 21 right, 4 wrong of 74, against v1's 20 and 4).
- Wired: `jev-1.16.0` pinned, Jev's wording for TypeSafe and the Gateway, per-backend thresholds; 550 of 550 production request hashes match the eval's. Per-request fetch p90: Jev 1.16 268–287 ms, Gemini v2 344–518 ms.

## Known biases

- **Catalogue descriptions are partly borrowed in 101 of 121 cases.** When the plugin ran, the transcript kept only the
  names of withheld skills. Their descriptions come from the listing nearest in time. In 58 cases at least one skill has
  no description at all.
- Skill bodies come from today's files, not from the version of that day.
- `none_loaded` can hide a skill that would have helped and that nobody noticed.
- 25 prompts contain the needed skill's name, which makes them easier than the rest.
- Circularity is caught only where the suggestion was recorded.
- About half the prompts needed a skill by selection. Real traffic has fewer, so read the rates per group and do not take
  the overall wrong-suggestion rate as a production rate.
