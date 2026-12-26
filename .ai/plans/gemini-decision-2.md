# Gemini Decision 2: requests and prompt versions to evaluate

Goal: every Gemini decision request uses `gemini-decision-2`, and each plugin has a question set written for that
model, ready to be compared with the current one. The current questions stay in production until an eval shows the new
ones are better. Jev (TypeSafe) requests do not change by a byte.

Sources: [Decisions API guide](https://aistudio.google.com/docs/decisions-api),
[model page](https://aistudio.google.com/docs/models/gemini-decision-2),
[Google Cloud best practices](https://docs.cloud.google.com/gemini/platform/models/capabilities/decisions).

## What the docs say that matters here

- Moving from v1 is not a drop-in swap: cutoffs have to be re-tuned on labelled examples.
- `score` confidence changed meaning: v1 returned the top level's probability, v2 returns how tightly the levels
  cluster. Checked live on one synthetic request: v2 returned 0.797 where its top level had 0.866.
- `noul` now covers the full 0 to 1 range instead of 0.01 to 0.99.
- Adding or removing sibling questions can shift v2 answers slightly, so calibrate with the production question batch.
- Questions: one decision each, the full question in `instructions`, positive phrasing, explicit criteria, clearly
  distinct score levels on a linear scale, a description for each choice option, only the input fields the questions need.

## 1. Requests (code-review, dev-kit, pr-proof, collegium, jev-skill-suggestion, fast-jev-compaction)

- [x] Change `GEMINI_MODEL` to `gemini-decision-2` in the six identical `hooks/providers/gemini.ts` copies, and build
      the auth error from the constant. Endpoint and request shape stay: the v2 docs use the same ones.
- [x] In the Gemini adapter, set a scale answer's `confidence` to its highest level probability, as the docs show. This
      keeps the meaning dev-kit's `lowConfidence` check (below 0.5) was built on.
- [x] Let `gemini(key, { model })` take a model, as `typesafe` does, so an eval can still ask v1 as the baseline. No new
      user option.
- [x] Update tests, READMEs, `plugin.json` option texts, docs pages (en and pl) and each `[Unreleased]` changelog.
      Historical records (old changelog entries, eval results, specs) keep `gemini-decision-1`.

## 2. New question versions (`gd2`), Gemini only

Same question keys, so the policy code reads them unchanged. Where a question is turned positive, its answer is
converted back to the old direction (`1 - p`) before the policy sees it.

- [x] **code-review, apply decision** (2 questions): `needs_owner_facts` asks about a fact the input "does not contain";
      ask instead whether the input is enough to judge the fix.
- [x] **code-review, change types** (7): add the criteria missing from `database`, `migration` and `raw_html_output`;
      cut the stacked conditions in `tooling` and `presentation_only`.
- [x] **dev-kit, story gate** (13): short single-claim instructions; move the exclusions ("X is not this") into criteria.
- [x] **dev-kit, pr_risk** (factor, diff, intent and policy questions): write each `notFor` level as one positive
      description instead of the appended "This level is not for: …"; separate adjacent levels that overlap; turn the
      policy question positive. `evidence.ts` is an unvalidated experiment and stays out.
- [x] **pr-proof** (5): add yes/no criteria, which none of the five has; ask whether behaviour changes instead of
      `no_behavior_change`; drop the always-empty `commits` field.
- [x] **jev-skill-suggestion** (ranking, 3 gate questions, one fit question per skill): turn `prose_suffices` positive;
      add criteria; drop the always-empty `recent_context` field.
- [x] **fast-jev-compaction** (2 per tool call): split "still needed" from "cannot be re-run", which one question now
      asks together; add criteria.
- [x] **collegium** (model, effort): describe when each tier and effort fits. Effort options now only repeat their name.

## 3. Making them comparable

- [x] Add `--model` and `--prompts current|gd2` to the existing runners: apply-decision, change-types, story-gate and
      pr-risk's `fe-eval.mjs`. Record the model and prompt version in each run. Jev with `gd2` is refused.
      `fe-eval.mjs` asks only pr_risk's factor questions, so its diff, intent and policy questions have no runner yet.
- [x] Put the `gd2` files beside those suites. Changed on approval: the other four plugins get suites too (below), so
      their `gd2` files live in those suite folders.
- [x] Build eval suites for pr-proof (`proof-signals`), collegium (`model-choice`), jev-skill-suggestion
      (`skill-choice`) and fast-jev-compaction (`compaction`), with cases from the owner's sessions, kept out of git.
- [x] Send each new question set once to v2 with synthetic input, to prove the API accepts it. This is not a quality result.
- [x] Run the plugin tests, `claude plugin validate` and `node scripts/verify-plugins.mjs`.

## Not in this plan

- Running the full evals, moving thresholds, switching production to `gd2`, releasing.
- **Do not release between step 1 and recalibration.** The Gemini cutoffs in apply-decision (0.1 / 0.15), story gate
  (0.775 / 0.9) and change types (0.8) were fitted on v1.
- The comparison to run next has three arms: v1 + current, v2 + current, v2 + `gd2`, each with its own fitted cutoffs.
