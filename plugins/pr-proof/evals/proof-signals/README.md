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
owner had labelled it screenshots and confirmed on 2026-12-24 that it needs none. The shipped Jev cutoffs depend on it: with PR 17 as
screenshots, jv3 at the shipped cutoffs misses 1, and the rule refits Jev to 0.02/0.00 with suppression off (71–72
unneeded) and Gemini v1 to 51 unneeded. Cutoffs come from `local/models/cutoffs.mjs`, a rule
fixed before tuning: at most 20% of kinds uncertain, then fewest needed proofs missed, then fewest unneeded suggested.

| Arm | Dev missed / unneeded / uncertain | fresh1 missed / unneeded / uncertain |
|---|---|---|
| Jev 1.14, production questions, rule cutoffs (3 runs) | 0 / 44–45 / 26–29 | 2 / 30 / 16–17 |
| Jev 1.16, production questions (3 runs) | 0 / 52–55 / 27–29 | 2 / 30 / 13–15 |
| **Jev 1.16, jv3 (shipped), 0.38/0.02/0.7** (2 dev runs, 3 fresh1) | 0 / 38–40 / 28 | 2 / 22–23 / 7–8 |
| Gemini v1, production questions, 0.23/0.09/0.7 | 0 / 48 / 28 | 2 / 32 / 10 |
| Gemini v2, production questions | 0 / 56 / 26 | 3 / 27 / 11 |
| Gemini v2, gd5 (reworded + `effect_shown_locally`) | 1 / 49 / 28 | not scored |

- On fresh1 jv3 misses 2 of 12 like the bases, but not the same units (it misses one api proof 1.14 caught and catches
  another); its gain there is in unneeded suggestions only. One unit on fresh1 is 8.3 pp.
- jv3 was composed from round 1's answers on dev (jv1's screen, flow and endpoint wording, production terminal and
  no-behaviour questions), so its dev score is in-sample; fresh1 is its one out-of-sample check.
- Gemini v2 at the current wording ties v1 on dev misses (0) but suggests more (56 vs 48), and misses one more on fresh1
  (3 vs 2) and in gd4/gd5 on dev (1 vs 0). Each gap is one unit; the owner ruled out staying on v1, which led to the
  Gemini v2 results below. AUC over all kinds on the owner's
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

## Results: Jev with the broad api question (2026-12-24)

jv4 is jv3 with only the endpoint question reworded to the owner's api definition, written by a writer isolated from the
Gemini prompts (checked from its transcript) and edited as a fresh agent-reviewer proposed. Labels are the corrected ones
(27 needed kinds), cutoffs by the old rule, two runs each; the keep rule was written before the runs.

| Arm | Cutoffs | Dev missed / unneeded / uncertain | Dev LOSGO |
|---|---|---|---|
| **jv3 (shipped)** | 0.38/0.02/0.7 | 0 / 41 / 28, 0 / 39 / 28 | 0 / 42 / 27, 0 / 39 / 28 |
| jv4 | 0.72/0.03/0.7 | 0 / 38 / 27, 0 / 36 / 28 | 1 / 35 / 27, 1 / 35 / 26 |
| jv4, margin rule 0.05 (not the keep rule) | 0.97/0.32/0.7 | 3 / 21 / 27, 3 / 24 / 27 | 2 / 26 / 28, 2 / 29 / 27 |

- **jv4 fixed its target and still failed the keep rule.** The four needed api kinds jv3 put at 0.03–0.40 went to
  0.85–1.00. The lowest needed kind is now a video unit at p 0.03–0.04 whose question jv4 did not change, and out of
  sample the rule parks `rejectAt` above it in both runs. The rule asks for 0 missed, so jv3 stays and fresh1 was not used.
- The gain is in-sample: the writer read the dev error list and four api diffs.

## Results: moving Gemini to v2 (2026-12-24)

The owner ruled out staying on `gemini-decision-1` and allowed Gemini its own wording and context. Their decisions: api
proof is any backend behaviour a request and its response can show (own endpoints, calls to external APIs, background
workers and jobs), blind PR 17 needs no proof, rounds run until the bar holds (at most 6), and fresh1 is reused as the check.
Later the owner ruled that a Terraform change alone needs no terminal proof, and `d76674ff92` was relabelled to match the
three other Terraform pull requests; the table below is on the old labels, and on the corrected ones gd11 at its frozen
cutoffs stays 0 / 41 / 28 and v1 is 0 / 68 / 25.

- **Why v2 lost on the shared questions:** six needed kinds sat at p 0.012–0.029, four of them api, and the rule had to
  drop `suggestAt` to 0.03. Two of the four api cases are outbound API calls and a worker change, which v2 reads as
  outside "what an endpoint returns"; the broad question took them to 0.97–0.99. The other two (`e340e34565`,
  `ae8e56a123`) stayed at 0.08–0.46 in every arm. At p ≥ 0.5 v2 already suggested fewer unneeded kinds than v1 (28 vs 35).
- **Rounds** (`prompts-gd6.mjs` … `gd12.mjs`, one change per arm except gd8, which rewrote three questions; each reviewed by agent-reviewer; all dev scores in-sample, since the
  writer read the dev errors): gd6 broad api question (0008b20945 and 2fa897ddd5 went to 0.97); gd8's flow question (video AUC 0.88 → 0.96);
  gd11 adds pages the backend serves (Swagger behind a permission) to the screen question; gd12 counts Terraform plans
  as terminal output. gd10 copied a static-look limit into the screen question and lost an expandable-row screenshot.
- **Cutoff rule amended after results:** with v2's sharp p the rule put `rejectAt` 0.01 under a needed kind, so gd6,
  gd9, gd11 and gd12 each missed one or more out of sample; gd11 and gd12 still did with the three lowest needed kinds
  lifted to 0.99 offline. gd7 (affirmative no-behaviour question) missed none out of sample (0 / 42 / 28, LOSGO
  0 / 42 / 29) but turned suppression off (`suppressAt` 1.00) and its gain rested on one video unit moving from 0.017 to
  0.025; it was passed over without a recorded comparison, so it is listed here. Gemini's rule now also keeps
  `rejectAt` at least 0.05 under the nearest needed kind (`cutoffs.mjs --min-reject-margin 0.05`); v1 is scored under the same rule.

| Arm | Dev missed / unneeded / uncertain | Dev LOSGO | fresh1 (frozen) |
|---|---|---|---|
| Gemini v1, production questions, margin rule 0.14/0.05/0.7 | 0 / 67 / 25 | 0 / 67 / 25 | 1 / 38 / 15 |
| **Gemini v2, gd11 (shipped), margin rule 0.21/0.02/0.72** | 0 / 41 / 28 | 0 / 38 / 30 | 0 / 20 / 10 |
| Gemini v1, old rule 0.23/0.09/0.7 | 0 / 48 / 28 | 0 / 48 / 28 | 2 / 32 / 10 |
| Gemini v2, gd11, old rule 0.80/0.06/0.72 | 0 / 28 / 28 | 1 / 29 / 28 | 0 / 12 / 14 |
| Gemini v2, gd12, margin rule | 0 / 34 / 28 | 3 / 33 / 25 | not scored |

- **The bar is not fully met.** gd11 meets it in sample and on fresh1, and misses none out of sample, but leaves 30 of
  141 kinds uncertain out of sample (21.3%) against the 20% cap; under the old rule it misses one out of sample instead.
  It was wired because the owner ruled out v1, and the owner confirmed keeping it.
- fresh1 had been used once for v2 (current wording, 3 / 27 / 11); gd11's wording never saw it. 12 needed kinds, so one unit is 8.3 pp.
- What the tool returns on dev: no kind suggested on 6 of 36 pull requests (v1 under the same margin rule: 1; at its old
  cutoffs: 3), suppression 1 of 36. Two of gd11's six need proof (`d76674ff92` terminal, `e340e34565` api); the tool
  leaves those kinds uncertain rather than rejecting them.
- Production requests match the recorded hashes for gd11 on dev (74/74) and fresh1 (46/46); Jev's jv3 requests are unchanged (74/74).

