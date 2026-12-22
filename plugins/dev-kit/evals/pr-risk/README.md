# PR risk evaluation

Run from the repository root with a recent Node version that supports TypeScript imports:

```sh
node plugins/dev-kit/evals/pr-risk/run.mjs --tag baseline
node --test plugins/dev-kit/evals/pr-risk/*.test.mjs
```

Live runs require `TYPESAFE_API_KEY` and the Claude Agent SDK's authenticated session for fallback slicing. Both the tool and runner default to the pinned `TYPESAFE_MODEL` in `hooks/providers/typesafe.ts` (`jev-1.14.0`); `--model` overrides it for an experiment. Private datasets and evidence belong in the ignored `local/` directory. Results go to `evals/.results/pr-risk/`.

`--risk-policy calibrated-v1` is the default scoring policy. `--risk-policy evidence-v1` opts into stricter rules for risk reductions. This scoring experiment is independent of `--risk-experiment atomic-v1`, which changes the questions sent to the model. Result summaries and case reports identify the selected policy. Exact recordings can compare scoring policies when their model requests remain unchanged.

`--variant causal-impact-v1` changes only the impact question's instructions in diff requests, and `--variant semantic-likelihood-v1` only the likelihood instruction. Both are evaluation-only, leave scoring unchanged, and did not meet their promotion gates. The default `dominance` and legacy `presence` and `v2` variants remain available. Unknown variant names are rejected.

## Labelled cohorts and the factor scorer

The labelled cohorts come from private repositories, so they live in a Cloudflare R2 bucket, never in git. `data.mjs` pulls a set into the ignored `local/data/<set>/` and verifies every file against the set's sha256 manifest:

```sh
bash scripts/with-r2-keys.sh node plugins/dev-kit/evals/pr-risk/data.mjs pull v8
node plugins/dev-kit/evals/pr-risk/fe-eval.mjs --replay
node plugins/dev-kit/evals/pr-risk/fe-eval.mjs --live --limit 20
node plugins/dev-kit/evals/pr-risk/e2e.mjs --limit 3
```

It needs the aws CLI and `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` in the environment; `scripts/with-r2-keys.sh` exports them from the git-ignored `.r2-secrets.sh` that `bash scripts/r2-secrets-init.sh` writes from 1Password. The sets are `v8` (the test cohort: frozen part states, recorded factor answers, PR bodies and sealed labels), `v5` (the development cohort) and `research` (archived write-ups and scripts).

- `fe-eval.mjs --replay` runs production's `hooks/factors.ts` on the recorded Jev answers. It fails unless every factor state and request body production builds equals the frozen ones byte for byte, and unless the cost equals the cohort's recorded baseline. A pass shows that production scores what the cohort measured.
- `fe-eval.mjs --live` sends the same states to Jev now and compares the result with the recorded answers, showing drift in Jev or in the questions. It reports request count, tokens and latency. `--backend gemini` sends them to Gemini Decision instead (`GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY`), comparing Gemini with the recorded Jev answers on the same scorer. `run.mjs` stays on TypeSafe.
- `e2e.mjs` runs the real `pr-open` skill through the Claude Agent SDK, refreshing each labelled PR's description in a sandbox: a bare origin at the PR's base and head, and the `gh` stand-in serving the PR's title and body. It scores the level that `pr-open`'s own `pr_risk` call returns, so slicing and context collection are part of the measurement. `--max-usd` caps the Claude spend.

All three use the metric from the cohorts: expected cost per case, with under-estimates counted twice and an unassessed case counted as medium, plus a paired, repository-clustered bootstrap interval. V5 is the development split. V8 is the test split, and every decision tuned on it uses it up.

The `v5` set is the raw development bundle, not an fe-eval layout. To run fe-eval on it, map `context-trial/{bindings,inputs-r1,inputs-r2,control}.json`, `factors/states.json` (as `factor-states.json`), `factors/full/{plan,result}.json` (as `plan-factors.json`, `result-factors.json`), `jev/runs/v5-1/prs.json` and `roster.json`, and write `jev/labels-g.jsonl` as `labels.jsonl` with a `weight` of 144/59 on view (b) `/audit` blocks and 1 elsewhere, as `factors/score-lib.mjs` does. Replay then passes on all 707 states, with view (b) at the recorded cost of 0.485.

### Gemini Decision on V5 (2026-11-12)

`gemini-decision-1` against the recorded Jev answers, two rounds over 707 states, 2428 requests (4 failed), p50 216 ms:

| View | Backend | Cost | Exact | Over | Under | Dangerous misses (weighted) |
|---|---|---|---|---|---|---|
| b | Jev (recorded) | 0.485 | 64.8% | 27.5% | 7.8% | 12 |
| b | Gemini | 0.478 | 68.4% | 18.8% | 12.7% | 19 |
| a | Jev (recorded) | 0.540 | 65.4% | 22.7% | 11.8% | 19 |
| a | Gemini | 0.573 | 66.4% | 15.6% | 18.0% | 31 |

On cost Gemini is at parity: Δ −0.006 [−0.079, 0.097] on view (b), +0.033 [−0.023, 0.130] on view (a). It sits lower on the scale, though: fewer over-estimates, more under-estimates and more dangerous misses (a high or critical case rated below its label). The thresholds were tuned on Jev over V5, so Jev has the home advantage here; a threshold for Gemini would have to be tuned on V5 and checked on V8.

### Gemini Decision 2 on V9 (2026-12-22)

V9 holds fresh pull requests from 22 repositories, split into 303 for development and 630 for one pre-registered check. Its reference level comes from two LLM judges, Fable 5.2 and gpt-6.3-astra, with DeepSeek V4.1 Flash settling their disagreements, and the metric is exact agreement with that level. On the check, `gemini-decision-2` with its own wording of the impact and complexity questions (`prompts-gd6.mjs`, attached to the factor request as `variants.gemini`) scored 67.0% against 60.8% for `gemini-decision-1`, Δ +6.2 pp [4.1, 8.8], with a weighted 79 dangerous misses against 89. `pr_risk` now sends exactly these requests: production and eval bodies match on every factor request of V5 and V9. Jev 1.14 scored 65.2% with 59 dangerous misses on the same check, not compared pairwise with Gemini.

`fe-eval.mjs --prompts current` sends what production sends, Gemini's variant included, so pass `--model gemini-decision-2` with it; with `gemini-decision-1` it would pair v1 with v2's wording.

### Jev 1.16 on V9 (2026-12-22)

TypeSafe has said it will deprecate `jev-1.14.0`. On the same check, `jev-1.16.0` on the shared wording scored 63.7% with a weighted 50 dangerous misses, against 1.14's 65.2% and 59. Tuning the scorer constants on V5 and V9-dev found no setting with +5 pp and no more dangerous misses than 1.14. Three rounds of Jev's own wording followed, written on V5 and V9-dev by writers who never read Gemini's prompts; the first (`prompts-jv1.mjs`, the impact question only) was kept at the default constants, under a keep rule amended after its run, and is what `pr_risk` sends as `variants.typesafe`. On development data it gained +4.3 pp over 1.14 on both runs and +5.2 to +6.5 pp over plain 1.16, but on the cases its writers never opened only +1.9 to +2.9 pp over plain 1.16. The keep rule looked at accuracy alone, and jv1 had the most dangerous misses of the three rounds (a weighted 47 against 40 to 44). Scored afterwards on the V9 check, which those writers never saw but which had already been used once, it reached 69.4% and 68.9% on two runs against 1.14's 65.2% and 65.6%: +3.3 to +4.1 pp, every interval above zero, with a weighted 58 and 60 dangerous misses against 59, so the second run crosses the dangerous-miss barrier by one. That second use of the check is not a confirmation.

## Read the metrics

`summary.metrics.endToEndExactAccuracy` divides correct **completed** assessments by every labelled case selected for the run, including preparation errors, failed requests and incomplete assessments. `wilson95` gives a 95% Wilson confidence interval for that proportion. An interval is not evidence that a 95% accuracy target has been met on fresh PRs.

`completed`, `failed` and `incomplete` partition the cases. A failure takes precedence over a returned prediction. A partial report, an explicitly incomplete report or a missing level counts as incomplete. `answered` counts any valid returned level and can overlap failures or incomplete reports. `completeAssessmentAccuracy` is selective accuracy; read it alongside `completeAssessmentCoverage`. The confusion matrix includes failure and incomplete columns. Class recall includes these cases in its support; precision uses completed predictions. Dangerous underestimates count returned low/medium predictions for high/critical labels and show how many were completed.

The older `exact`, distance, axis and flag fields use completed assessments. The experimental summary separately counts requested, completed and incomplete experimental assessments, missing reports, and present/absent/unknown/missing signals. An experiment with all answers present can still contain unknowns; response completeness does not validate those answers or change production risk decisions.

## Replay and frozen slices

```sh
node plugins/dev-kit/evals/pr-risk/run.mjs --replay path/to/results.json --tag replay
```

Jev requests must match their full request hash, including model, questions and state. Existing exact SHA1 keys remain accepted; new recordings include SHA256 hashes, question/state hashes and response models. Identical requests consume answers in recorded order. Prompt changes require fresh responses. `--replay` never calls the slicing SDK and rejects `--gh-context`; supply PR context through the dataset or `--prs` instead. Git repositories and required commits must also be available locally for a fully offline run.

New `--slicing-cache` entries include the slicing request hash. Existing id-only caches require `--allow-legacy-slicing-cache`, which explicitly freezes an unverified partition. Old Jev recordings without request hashes require the separate `--allow-legacy-replay` flag, allowing weaker kind/title/length matching. Neither legacy mode validates changed prompts. Provenance records both opt-ins and actual legacy uses.

`evaluationScope` and each case's provenance distinguish caller slices, fallback slicing, frozen caches, context and execution evidence. A replay or frozen-slicing run measures an assessment component. A benchmark of the full `pr-open` workflow needs that caller's actual slice generation and context collection, fresh responses, and independently labelled PRs. Existing development corpus agreement does not establish that quality.

## Evidence and experimental questions

`--execution-context local/evidence.json` accepts an object keyed by dataset case id. Each value is the tool's execution context array:

```json
{
  "case-id": [
    {
      "path": "src/changed.ts",
      "sources": [
        {
          "path": "src/caller.ts",
          "ref": "<full base or head commit SHA>",
          "symbol": "optional source symbol",
          "facts": ["exact excerpt from that committed source"]
        }
      ]
    }
  ]
}
```

Dataset cases may also carry `execution_context`; the external mapping takes precedence. The tool validates source excerpts, commit refs and size bounds, and sends evidence only to the relevant slice. Provenance stores evidence hashes and presence; the requests retain the supplied evidence in their state.

Add `--risk-experiment atomic-v1` to request the optional enforcement, external-effect, data-integrity, shared-path and ordering questions. Each question has a paired evidence-sufficiency answer. Results appear under each case's `experimental` field and the separate summary; missing or invalid answers remain incomplete and uncertain evidence remains unknown. Changed experimental questions, evidence or state need a fresh live run. These signals do not alter the production risk level.
