# Compaction evaluation

This suite measures whether `src/compact.ts` keeps the tool outputs a session still needed after a compaction and drops
the rest.

## Run it

From the repository root, with a Node version that strips TypeScript types:

```sh
node --test plugins/fast-jev-compaction/evals/compaction/metrics.test.mjs scripts/decision-eval.test.mjs
node plugins/fast-jev-compaction/evals/compaction/run.mjs --dry-run
node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend gemini --model gemini-decision-1 --prompts current --tag gd1-current
node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend gemini --model gemini-decision-2 --prompts current --tag gd2-current
node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend gemini --model gemini-decision-2 --prompts gd2 --tag gd2-gd2
node plugins/fast-jev-compaction/evals/compaction/run.mjs --backend typesafe --prompts current --tag jev-current
node plugins/fast-jev-compaction/evals/compaction/metrics.mjs plugins/fast-jev-compaction/evals/.results/compaction/gd2-gd2/answers.jsonl
```

`--dry-run` builds every request, sends nothing and prints counts and sizes. A live run sends the cases to the model's
provider and reads `GEMINI_DECISIONS_API_KEY`, `GEMINI_API_KEY` or `TYPESAFE_API_KEY`. `--limit`, `--concurrency` and
`--data` do what they say. Each line of `answers.jsonl` holds the model, the prompt version and the SHA-256 of every
request body. `metrics.mjs` takes `--high-confidence` to score only the surest labels, and `--max-costly 0.1` to cap
the costly error when it tunes the cutoffs on dev; the default cap is what the current cutoffs reach there. Intervals are 95%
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
