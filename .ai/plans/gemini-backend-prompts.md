# Backend-specific prompts and gd3

Goal: production can ask Gemini its own questions while Jev keeps the current ones byte for byte, and Gemini Decision 2
gets a question set (`gd3`) built from the three-arm results. A plugin moves to v2 only where an eval shows v2 wins.

Owner decisions (2026-12-17): PR #99 keeps v2 only in jev-skill-suggestion; the other five go back to v1. Compaction
stays out of gd3: its AUC is near chance in every arm, so it needs different questions, not new wording.

## 1. Models back to v1 where v1 wins

- [x] `GEMINI_MODEL` back to `gemini-decision-1` in code-review, dev-kit, pr-proof, collegium and fast-jev-compaction;
      jev-skill-suggestion stays on `gemini-decision-2`. Changed: the adapter copies must stay identical, so all six say
      v1 and jev-skill-suggestion picks v2 in its own `DEFAULT_MODEL`. The confidence rewrite stays: on v1 it is a no-op.
- [x] Docs, option texts, READMEs and `[Unreleased]` entries say which model each plugin asks.

## 2. Backend-specific questions in production

- [x] `DecisionRequest` takes an optional per-backend variant: reworded questions by key, keys asked in the opposite
      direction (answers turned back before the policy reads them), and the input fields to send. `ask` applies the
      variant of the provider it sends to; Jev requests stay byte-identical, which a test pins.
- [ ] The same for jev-skill-suggestion and fast-jev-compaction, which build requests their own way. Deferred:
      collegium already goes through `ask`; the other two key questions per skill or tool call, so the hook is built
      only if gd3 wins there.
- [x] Eval runners take any `--prompts gd<n>` from the suite's `prompts-gd<n>.mjs`. Changed: they keep their own
      transform, since gd2 rewords some questions per key at run time; the winner becomes a static `PromptVariant`
      when it is wired in step 4.

## 3. gd3

- [ ] Error analysis on dev splits only: per suite, the questions where v2 errs more than v1, under current and gd2
      wording, with failure categories.
- [ ] Write gd3 per suite: each change answers a category from the analysis and a rule from Google's guide; keep gd2
      wording where it helped on v2.
- [ ] Iterate on dev with cutoffs fitted on v2. pr_risk iterates on V7; V8 is spent.
- [ ] One holdout run per suite: v1 + current, v2 + current, v2 + gd3.

## 4. Decide

- [ ] Per plugin, wire the winner: model and Gemini variant. Re-fit its cutoffs on v2 if it moves.
