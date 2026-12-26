# Compaction evaluation

This suite measures whether `src/compact.ts` keeps the tool outputs a session still needed after a compaction and drops
the rest.

## Run it

From the repository root, with a Node version that strips TypeScript types:

```sh
node --test plugins/fast-jev-compaction/evals/compaction/metrics.test.mjs scripts/decision-eval.test.mjs
node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend gemini --model gemini-decision-2 --dry-run
node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend typesafe --model jev-1.16.0 --dry-run
node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend gemini --model gemini-decision-2 --tag gd2-prod
node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend typesafe --model jev-1.16.0 --tag jev116-prod
node plugins/fast-jev-compaction/evals/compaction/metrics.mjs plugins/fast-jev-compaction/evals/compaction/local/models/answers/gd2-prod/answers.jsonl
node plugins/fast-jev-compaction/evals/compaction/metrics.mjs plugins/fast-jev-compaction/evals/compaction/local/models/answers/jev116-prod/answers.jsonl
```

`--dry-run` builds every request, sends nothing and prints counts and sizes. A live run sends the cases to the model's
provider and reads `GEMINI_DECISIONS_API_KEY`, `GEMINI_API_KEY` or `TYPESAFE_API_KEY`. `--limit`, `--concurrency` and
`--data` do what they say. A run asks production's wording from `src/wordings.ts`, or with `--wording <module>` the
`wording` that module exports. Answers go to the ignored `local/models/answers/<tag>/`: each line of `answers.jsonl` holds
the model and the SHA-256 of every request body, and `run.json` names the wording. `metrics.mjs` takes
`--high-confidence` to score only the surest labels, and `--max-costly 0.1` to cap the costly error when it tunes the
cutoffs on dev; the default cap is what the current cutoffs reach there. Intervals are 95%
bootstraps over whole sessions.

Every request is production's full batch, with two questions for each call outside the pinned messages. Only the
labelled calls are scored.

## The data

The cases come from private sessions, so they live in the ignored `local/` directory and never in git. `pnpm eval:data pull
fast-jev-compaction/compaction` restores them from R2 at the tarball `eval-data.json` pins. Text was redacted by pattern for
credentials and e-mail addresses. `local/extract/` holds the labels and the scripts that rebuild the cases.

**The labels are not confirmed by the owner.** An agent read the evidence and wrote them.

There are 57 compactions from 57 sessions, 25 in dev and 32 in holdout. The plugin ran in all of them. Of 946 logged
compactions, 407 could be rebuilt so that the message, call and token counts match the plugin's own log line. The cases
were drawn from those. Outputs are stored as lengths, which is all the plugin sends about them.

143 calls are labelled, 86 with high confidence and 57 with low:

| Outcome of the output | dev | holdout | Evidence |
|---|---|---|---|
| `refetched` | 13 | 19 | a later turn made the same call again |
| `used` | 12 | 8 | a later turn relied on content found only there |
| `unused` | 26 | 34 | no later turn did either |
| none | 17 | 14 | the output was too short for production to cut, so only the call is scored |

Calls with signs of later use were sampled on purpose. Each label carries a `weight` that restores how often its kind
occurs among the rebuilt compactions.

## The metric

- **Costly: a needed output is dropped.** `used` and `refetched` outputs are also shown apart.
- **Cheap: an unused output is kept.**

The baselines keep everything, drop every output, or keep only what `Read` returned.

## Known biases

- The sessions continued from what the plugin kept at the time. A dropped output could only show up as `refetched`, and
  a kept one only as `used`, so the labels depend partly on the older model's decisions.
- An output that was dropped and silently missed looks `unused`.
- A refetched output was needed, but fetching it again may have been cheap. The `gd2` wording asks whether a call can
  simply be repeated, so it is expected to drop such outputs on purpose. Compare the arms on `used` first.
- The weights run from 10 to 691. The 52 needed outputs carry about as much information as 26 equally weighted ones, and
  about 14 of those are in holdout. Expect wide intervals.

## Moving to Jev 1.16 and Gemini Decision 2 (2026-12-25)

Plan: `.ai/plans/compaction-models.md`. Run logs and every number: `local/models/RUNS.md` (git-ignored, in R2).

- Production's two questions were at chance on every model (AUC 0.48–0.60): the result question's "re-running would not do" clause made a needed `Read` score 0.04–0.05, and every arm dropped every output at 0.5.
- One question per output, "does it belong to work still in progress", worded per backend (R3), lifted AUC to about 0.77; the decision-basis question answered yes to almost everything, and wording rounds R4–R7, result heads (R6) and code facts did not beat R3.
- Labels: a two-labeller panel (Opus, gpt-6.2-sol) settled by a third model; gpt cited copies Claude Code re-emits after a compaction boundary for 45 of 162 "needed" labels. Needed outputs are now almost all re-fetches.
- Frozen on pooled dev + check-1: Gemini v2 result cutoff 0.28 (Read 0.23); Jev 1.16 asked twice and averaged, cutoff 0.78 (Read 0.38), later refitted (below); calls never dropped. On untouched check-2 (33 compactions, one needed output ≈ 6 pp): Gemini 70.2% needed dropped / 7.0% unused kept / 0 fallbacks, Jev 75.9% / 6.6% / 0; keep-only-Read 63.4% / 12.1% / 3; old models 100% dropped.
- They pass only under assumption A (compared with keep-only-Read at a matched share of unused kept), which the owner accepted after the check (2026-12-25). Jev's matched pass is robust; Gemini's holds only at cutoffs ≤ 0.21 and misses by one small output at the closest matched point. At the registered, unmatched condition both miss keep-only-Read.
- Jev refit (2026-12-26): three more production runs scored at 0.78 / Read 0.38 kept 6.5%, 10.3% and 12.9% unused, so two broke the 10% cap. A pre-registered joint fit on the three picked cutoff 0.90 (Read 0.40): 72.6–77.0% needed dropped, 4.7–8.5% unused, 7–8 fallbacks per run (LOSO 74.9% / 8.3% / 7.7). The cap holds by about one heavy output whose p moves across 0.40 between runs, so an occasional run above 10% is expected. A fourth run, registered before its answers, scored 72.6% / 5.3% / 8 at these cutoffs. On check-2, now spent, it scores 87.4% / 6.6% / 0, and at the matched point 34.6% against keep-only-Read's 63.4%.
- Dropping the `call_` question (it decides nothing at call cutoff 0) moved the `result_` answers: Gemini's frozen cutoffs then kept 17.3% unused on check-2, and Jev's refit lost 2.3 pp. Both backends keep it.
