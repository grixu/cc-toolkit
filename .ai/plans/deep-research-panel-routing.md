# deep-research: panel decides, refuters only on dispute

## Context

The first milestone (2026-12-22) showed the decision panel adds cost and time without a measurable quality gain:

- `routeClaim` sends every critical claim to a refuter on medium and large, even when Jev and Gemini agree. `CRITICAL_RE` matches any digit, so 78–86% of claims are critical and the panel saves almost no refuter calls (r12: 85 refuters for 94 claims; r17: 276 for 307).
- Production ran Gemini Decision 1, while the support cutoffs were fitted on Gemini Decision 2.
- The completeness gate fails on the per-sub-question coverage question: the backends land in the band or disagree (r17 q3: Jev 0.09 against Gemini 0.70), so every run goes to the round limit. Coverage and completeness inputs reach 16k and 45k characters.
- A judge-caller courier once dropped `question.text` and the call was lost.

Owner decision (2026-12-22): when both backends agree, the result stands (accept → verified, reject → dropped); only disagreement, band or no answer goes to refuters. Gemini Decision 2 replaces Decision 1, copied from PR #99.

## Steps

- [x] 1. Routing: an agreeing panel verdict is final for every claim, critical or not; refuters only on disagree, band, none, or an unanchored quote. Drop `refuteCritical` and its degradations; update tests, ADR, README. Done: `disputed-only` removed, `one-refuter` kept for large; the 300-claim large test now reaches round 4.
- [x] 2. Gemini Decision 2: copy `hooks/providers/gemini.ts` from `origin/feat/gemini2` (PR #99) into every plugin that carries the copy, so `verify-plugins` stays green and the merge with #99 is clean. Done: 7 copies, plus #99's test updates in dev-kit, pr-proof and fast-jev-compaction.
- [x] 3. Panel questions: replay the saved coverage, completeness and support calls from the milestone journals against Jev 1.16 and Gemini 2; rewrite the questions and inputs (one sub-question, only its claims, literal criteria) and keep the version with fewer band/disagree verdicts and the better agreement with labels; refit coverage cutoffs. Done (`evals/local/panel-prompts/REPORT.md`): the question wording added nothing; coverage gets its own cutoffs (held-out accuracy 0.81 → 0.93, band 22% → 5%) and a lone backend never settles it; support and completeness questions unchanged.
- [x] 4. Courier: validate each research_judge argument object before the call and retry a malformed call once. Done in the workflow: a result whose error names a missing or misshapen argument is re-sent once alone, then counts as unscored; prompts and judge-caller.md say each object is the complete argument object.
- [x] 5. Eval: 3 medium runs on eval accounts; report rounds, cost, time, band/disagree rate and criteria against r15–r17. Done (r27–r29, `evals/local/milestone/report.md`): refuters −58%, agent calls −53%, cost $15.43 against $21.86 a run, time unchanged, criteria 24/30 against 25/30 (within noise; Q8 fails on an outdated fact sheet), gate passed 1 of 3 against 0 of 3.
