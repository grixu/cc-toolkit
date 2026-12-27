---
paths:
  - "plugins/*/hooks/decision.ts"
  - "plugins/*/hooks/providers/**"
  - "plugins/code-review/evals/apply-decision/**"
  - "plugins/code-review/evals/change-types/**"
  - "plugins/collegium/evals/model-choice/**"
  - "plugins/dev-kit/evals/pr-risk/**"
  - "plugins/dev-kit/evals/story-gate/**"
  - "plugins/fast-jev-compaction/evals/compaction/**"
  - "plugins/jev-skill-suggestion/evals/skill-choice/**"
  - "plugins/pr-proof/evals/proof-signals/**"
---
# Moving a decision to a new Jev or Gemini Decision model

Lessons from moving code-review's `apply_decision` to `jev-1.16.0` and `gemini-decision-2` (2026-12-18;
numbers and commands in `plugins/code-review/evals/apply-decision/README.md` and
`plugins/code-review/agent-engineering/experiment-log.md`). Each decision moves in its own session.

## The goal is fixed

Every decision moves to `gemini-decision-2` and `jev-1.16.0`; staying on `gemini-decision-1` or `jev-1.14.0` is never an
outcome, however the numbers come out. When the new model scores worse, that sets the work: reword the questions,
change what the model is sent, or reshape the requests, round after round, until it beats the old model's baseline.
The old model is the bar to clear and the paired baseline, not a fallback. Report a round that still misses as a miss
and propose the next change; never recommend keeping the old model.

## What we learned

- **A newer model is not better on the old questions.** `gemini-decision-2` on the shared questions scored AUC 0.738,
  below v1's 0.771. With its own wording of the same two questions, sent through `variants.gemini`, it reached 0.808.
  It reads criteria literally and answers more decisively, so rewording the questions for it is part of the move.
- **Jev 1.16 got better with the questions unchanged** (AUC 0.777 → 0.815, automation at equal risk 18% → 36%).
  Two reworded prompts for it stayed inside the retest noise. Measure Jev on the current prompt before rewording.
- **The scale of p differs by model and version, so cutoffs never carry over.** Each backend keeps its own
  thresholds, re-tuned per model. Compare models at equal realized risk (each one's cutoffs tuned leave-one-run-out
  to the same error budget, `compare.mjs --realized`), never at one shared cutoff.
- **Gemini v2 is deterministic for an identical request** (417 of 418 repeated answers identical, all within 2e-8). A rerun measures
  nothing; p moves only when the request text moves. Replayed and live requests differed by a median Δp of 0.04 for
  v1, so judge the margin to the nearest negative against that, not against a rerun. Jev is not deterministic:
  its retest noise was AUC ±0.02, so rerun it once before believing a gain.
- **Automation at fixed cutoffs fell between run sources.** Gemini automated 33.5% on dev and 14.2% on the holdout at
  the same cutoffs, with 0 wrong. The drop is confounded with censoring (below) and stays unexplained, so report
  leave-one-run-out next to the dev figure, and keep one untouched check for the end.
- **With about 30 negatives, one or two cases set the cutoff, and a budget like "≤1 wrong per 500" cannot be
  certified:** 0 of 32 negatives applied still allows up to 8.9% of negatives (one-sided 95%), about 3 per 500 fixes here.
  Ask the owner for an acceptable upper bound, and report the margin from the cutoff to the nearest negative.
- **Runs where the model was live are censored.** What it auto-applied was never asked, so it has no label. Count
  those runs separately, and leave them out of the wrong count: their "0 wrong" is partly unobserved.

## What pr_risk added (2026-12-22)

Numbers and commands in `plugins/dev-kit/evals/pr-risk/README.md`; the run logs stay in its git-ignored `local/`.

- **Gemini v2 again needed its own wording.** With the factor questions reworded for it (`prompts-gd6.mjs`), it beat v1 by
  +6.2 pp exact agreement on a pre-registered check. Jev 1.16 missed the owner's +5 pp bar over 1.14, at its default
  constants, after a pre-registered constants grid, and after three wording rounds (best +4.3 pp on dev).
- **A wording gain can sit in the cases its writer read.** Log every case id a prompt writer opens and report Δ on the
  rest: Jev's rounds gained +5.2 to +6.5 pp over the plain prompt on the full dev sets, but only +1.9 to +2.9 on unread cases.
- **The writer for one backend never reads the other's prompts, nor reports that quote them.** Check it from the
  writer's transcript before reporting a round.
- **Pre-register the keep rule on both accuracy and dangerous misses.** A rule that keeps rounds on accuracy alone froze
  the round with the most dangerous misses.
- **Size the confirmation set before freezing it.** On pr_risk, a paired exact-agreement interval is about ±3.8 pp at
  250 pull requests and ±2.9 pp at 400, so a +5 pp bar or a 3 pp non-inferiority margin needs the larger set.
- **When owner labels are imperfect, label with an LLM panel.** Two strong judges label independently and a third
  model settles only their disagreements; the panel's level is the reference. On V9, Fable 5.2 and gpt-6.3-astra agreed
  on 217 of 303 cases. Fable on eval tokens costs about 1.6% of a 5-hour window per case and has its own weekly scope,
  so a 300-case set takes a day across the three tokens.
- **Measure what the whole tool reports, not only the level.** Switching Gemini v1 → v2 left the diff and intent wording
  unchanged, yet changed the reported change types in 184 of 303 cases and flags in 50. Run production `assess` with
  both models on dev before wiring, even when only the level is the target.
- **Have a fresh verifier check every result you report.** Independent agent-engineer verifiers here caught a CI
  computed over the wrong number of rounds, Gemini phrasing that reached a Jev writer through a report, and claims
  worded stronger than the data. None changed a decision; all changed what the owner was told.
- **Record the old model's answers while it still answers.** Every later check needs the old model as a paired
  baseline; once it is retired, no new set can be scored against it.

- **Keep evaluation small; the owner accepts noise over token spend.** Reuse the labelled sets (pr_risk: V5, V9) before
  labelling new ones. A new panel-labelled set needs the owner's go-ahead, and about 250 cases (±3.8 pp) is enough;
  don't size a set to certify a bar the owner would accept on a smaller one.

## What story-gate added (2026-12-23)

Numbers in `plugins/dev-kit/evals/story-gate/README.md`; run logs in its git-ignored `local/models/RUNS.md`.

- **Wording carried over from earlier rounds makes a dev gain in-sample.** Gemini 2's gd4 took four questions from
  rounds already picked on dev answers, scored 17/20 against v1's 16, and then skipped a story PR on the holdout. Treat
  such a round's dev score as fitted, and lean on the holdout.
- **Pick the threshold by a pre-registered mechanical rule.** gd4's hand-picked 0.75 sat 0.04 under the fact of the story
  PR it then skipped, inside Gemini's replay shift. The later rounds fitted on dev, then raised the threshold until the
  margin to the nearest story PR was at least 0.05.
- **A question at chance level that the model answers with certainty costs more than it guards.** Jev 1.16 answered
  three story questions at 0.97–1.00 with holdout AUC 0.46–0.55, and each of them overrides every skip fact. Before a
  round, check each question's AUC and which PRs it alone decides.
- **More context changes what a question means.** A function-context diff made one localized fix look non-local to
  Jev 1.16 and cost a skip PR; it gained nothing elsewhere.
- **Stop a round when the writer's best offline mix misses the bar.** The best per-question mix of every measured
  Gemini 2 wording reached 24/33 against a bar of 27; two more rounds landed at 23.
- **Check the owner's labels against the panel before trusting either.** On 20 blind PRs the owner agreed with the
  astra + GLM panel on 13. Once the owner labelled the sets by hand, every production arm skipped story PRs.
- **When a label rests on a reason no question asks about, no threshold can fix it.** Fitted on the owner's labels,
  every arm fell to 0 skips at 0 story PRs skipped. Two questions about effects outside the code, plus what the
  repository is for, brought Gemini 2 back to 34 of 81 skips on dev (in-sample).
- **A gate with a fallback needs one backend, not an average.** Averaging both backends needed thresholds for the pair
  and for each one alone; asking one backend and falling back on failure needs only the per-backend thresholds.

## What proof-signals added (2026-12-24)

Numbers in `plugins/pr-proof/evals/proof-signals/README.md`; run logs in its git-ignored `local/models/RUNS.md`.

- **Find the needed cases a sharp model puts at the floor before rewording.** Gemini v2 first lost to v1: six needed kinds
  at p 0.01–0.03 forced the suggest cutoff to 0.03, while above p 0.5 it already suggested fewer unneeded kinds. Lifting
  those cases offline to 0.99 and refitting showed the ceiling (two cases: 56 → 41 unneeded) and named the target.
- **A label can mean more than the question asks.** The owner's api proof covered outbound API calls and background
  workers, while the question asked what an endpoint returns; v2 read it literally and scored two such PRs at 0.012 and
  0.017. Ask the owner what a kind means, then reword: the broad question took both to 0.97–0.99.
- **Brief a writer from production's text, not an earlier arm's.** A brief that said "keep production's static-look limit"
  pulled a limit from an earlier round instead; it cost a needed screenshot (0.95 → 0.03).
- **With a sharp model, the miss-first rule parks a cutoff 0.01 under a needed case and misses it out of sample.** For
  the best Gemini 2 arm, lifting the three lowest needed cases offline still left one leave-one-group-out miss. A hard
  reject margin of 0.05 in the grid removed it for that arm (others still missed 1–10), at the cost of more uncertain
  out of sample (21.3% against a 20% cap). A rule changed after results needs the old rule's numbers beside it, and
  every arm refitted under both, so a passed-over arm is not lost.
- **Criteria can push Jev 1.16 to the floor.** Yes/no criteria on all five questions put a third of its answers below
  0.02 and turned one question's AUC to 0.24; a rule that misses nothing first then had no cutoff left. Check the p
  histogram of a reworded arm before reading its counts.
- **Per-question mixes are cheap to preview offline.** Taking Jev's reworded screen, flow and endpoint questions and
  keeping the production ones for the rest beat every whole round; the mix ran live as its own arm, scored in-sample.
- **A scope question does not fix labels that rest on habit.** "Can the effect be shown locally" scored 3 needed PRs at
  0.03–0.20, which capped its cutoff and left it a 4-suggestion gain; a fixed precedence rule (video over screenshots)
  missed a quarter to a third of needed proofs: the owner's labels
  follow per-PR judgement no question carries.
- **An error list handed to a writer is a read-set.** Listing each dev error with its label and p makes every dev gain
  in-sample, whatever the writer's log of opened cases says.
- **A writer brief must not name the other backend's files, even as a layout example.** One Jev writer opened a Gemini
  prompt that way and its round was discarded.
- **One relabelled case can carry the cutoffs.** Treating one docs-only PR as needing no proof is what keeps
  suppression on and the dev misses at 0; ask the owner to confirm such a case before shipping cutoffs that rest on it.
- **Lifting one floor case exposes the next.** Jev's broad api question took four needed api kinds from 0.03–0.40 to
  0.85–1.00, but a needed video unit at 0.03–0.04, whose question it left alone, then set `rejectAt`, and out of sample the
  rule missed it. Before a round, list every needed kind under the cutoff it would leave, not only the one you target.
- **A miss-first rule trades errors the user sees.** Fitted cutoffs removed every dev miss but made the tool suggest a
  kind on 32–33 of 36 pull requests instead of 23–24; report that shift next to the counts.

## What skill-choice added (2026-12-24)

Numbers in `plugins/jev-skill-suggestion/evals/skill-choice/README.md`; run logs in its git-ignored `local/models/RUNS.md`.

- **Read the model from the response, not the request.** The runner recorded the model it asked for, so `jev-latest` looked
  measured; one direct call showed it still answered as `jev-1.14.0`.
- **Fit cutoffs on the answers alone; report timeouts apart.** Two Gemini v2 runs with identical answers fitted different
  cutoffs (0.80/0.61 and 0.78/0.74) only because different requests were slow, and production masks those.
- **Blind owner labels drawn from one model's ranking lean toward that model.** The owner's options came from Gemini v2's
  top three, so a skill v2 never ranked could not be chosen; the panel re-labelled the same prompts from the full catalogue.
- **When the gate is at chance, the rule switches it off.** Jev's three gate questions scored AUC 0.58–0.62 on both
  versions; the rule fitted 1.14's gate at 0 and the reworded 1.16 arm's at 0.08 (production's 1.16 at 0.65 cost it right
  units), and the gain sat with the reworded `fits` (AUC 0.85 → 0.90).
  Check each question's AUC before rewording, and spend the round on the one that separates.
- **A pass inside one cutoff step is not a margin.** Jev's frozen arm beat 1.14 by one unit on dev, while a 0.01 step of
  the fits cutoff moved 2–8 units; report the slope next to the pass and rehearse on a spent set before the holdout.
- **Keep the measured question keys when wiring a reworded arm.** Jev's `named` question went into production under the
  old `prose_suffices` key with its orientation set per backend, so the hook's requests matched the eval's byte for byte
  (550/550) and the frozen answers still apply.

## What change-types added (2026-12-25)

Numbers in `plugins/code-review/evals/change-types/README.md`; run logs in its git-ignored `local/models/RUNS.md`.

- **For a tool that removes work, a raw count rewards its errors.** Both new models first missed the old models' count of
  removed lens–file pairs. A blind Fable + Opus panel on the disputed pairs showed most of the old models' surplus was
  wrong removals (Gemini v1: 107 wrong to 71 right), so the bar became "at least as many right and at most as many
  wrong pairs as the old model at its own rule threshold".
- **A reworded arm removes pairs no earlier label covers.** Label every pair a new arm removes before scoring it; three
  more blind batches were needed as the rounds moved.
- **Censor per pair, not per run.** Dropping every run where the tool was live lost 23 of 39 holdout runs; reading what
  it removed from the tool results in the transcripts kept them, with only those pairs unscored.
- **One synthetic negative set the threshold for both new models.** A framework config the app loads at startup read as
  tooling at p 0.72–0.75; one clause per backend took it to 0.17 and let the rule pick 0.60 for both.
- **A pass by one pair on a case the writer was shown is not yet a pass.** Gemini's 72 against 71 hung on one file
  described in the brief; report the score with the writer's read set dropped from both arms (here 68/40 against 67/64).
- **A billing error looks like a model that removes nothing.** The runner exited 0 and printed "removed 0" when TypeSafe
  ran out of credits; check every call's status before reading a round.

## What compaction added (2026-12-25)

Numbers in `plugins/fast-jev-compaction/evals/compaction/README.md`; run logs in its git-ignored `local/models/RUNS.md`.

- **An escape clause in a question sends a literal model to the floor.** "Re-running the tool would not do" made both new models score a needed `Read` at 0.04–0.05; two hand-made cases with obvious answers showed it in four requests, before any round.
- **Batching was not the cause of flat p.** One question per request moved AUC by under 0.02; test the cheap explanation before rebuilding context.
- **A "was this the basis of a decision" question answers yes to nearly everything,** and combining questions by max lets one such question flood the rest. Score each question's AUC and drop the flat one before combining.
- **A baseline that breaks the caps is not a bar.** Keep-only-Read kept 39% unused and fell back in 24 compactions; compare at a matched operating point, and ask the owner before the round, not after.
- **Labellers read copies the host re-emits.** Claude Code re-pastes earlier tool output after a compaction boundary; one labeller cited only those copies for 45 of 162 needed labels. Tell labellers to ignore them.
- **A fresh set from later sessions can be a different population.** After the owner moved to REPL mode, 98% of tool calls at the hook were `REPL`/`Poll`, so keep-only-Read equalled drop-everything there; check the tool mix before labelling a set.
- **A non-deterministic model can need repeated asks in production.** Single Jev 1.16 runs failed the cross-run fit check; averaging two asks passed it, at twice the requests.
- **Fit a non-deterministic model's cutoffs jointly on at least three runs.** Jev's averaged cutoffs, fitted on one run, broke the unused cap on 2 of 3 later production runs. The joint refit holds on all three, by about one heavy output: near the cutoff, the run-to-run shift in p is as large as the gap to the cap.
- **A question that decides nothing still shapes the others.** Dropping compaction's `call_` question, unused at its cutoff of 0, moved Gemini's `result_` answers (median Δp 0.006, up to 0.54) and broke its frozen cutoffs. Remove a question only with a re-measurement.


## What model-choice added (2026-12-26)

Numbers in `plugins/collegium/evals/model-choice/README.md`; run logs in its git-ignored `local/rounds/RUNS.md`.

- **Group a round's errors by the choice behind the label before the next round.** 6 of jv2's 8 too-weak picks were one
  instruction from one session, and its label contradicted the owner's stated rule. The label was wrong, not the wording.
- **"Already settled" matches nearly every brief.** A literal model took a clear goal for a settled approach and sent 10
  of 17 hard tasks down (final labels). Say that the method is decided, not only what is wanted.
- **An old model that always gives the safe answer sets a bar nothing useful can meet.** Jev 1.14 sent almost everything
  to high, so its 0-1 weaker picks were a constant, not skill. Put the constant baselines in the table and ask the owner
  for a limit before the first round.
- **Scale a limit to the size of the check set before running it.** 3 of 51 became 1 of 26 by rounding down, and the arm
  missed by one task in two of three runs.
- **Check that every option still gets picked.** Both new arms gained hits overall while never choosing low, which the old
  Gemini did; the total hid it until a verifier counted picks per option.

## What size added (2026-12-27)

Numbers and arms in the git-ignored `plugins/deep-research/evals/local/panel-prompts/RUNS.md` (in R2).

- **A count in an option's text decides for both models.** deep-research's size options said "a comparison of 4 or more
  options → large"; Jev 1.16 and Gemini 2 both followed it literally and sent four medium questions to large in agreement,
  so agreement was no safeguard. Defining the unit to count ("a sub-question is one point to investigate; the same point
  checked for several items counts once") took the panel from 16/24 to 19/24 (holdout 9/12 against 7/12, at the bar).
- **Decide whether the label or the option text is right before a round.** The over-sized questions matched the option
  text and contradicted the dataset's labels; the owner's call on one example (medium) set what the round had to change.
- **A tie rule is a decision too; score it.** "Take the larger size on a split" over-sized every split it settled
  (3 of 3, then 4 of 4), while one backend alone was right on most of them. The owner moved splits to an LLM (the
  planner picks one of the two sizes); a split exists only when both keys are set.
- **Check that production ever exercised the decision.** Every milestone run passed `--size`, so the size question had
  never run live; replaying production's request on the labelled questions was the first measurement.

## How to run the move

1. Ask the owner up front for the error budget (as realized wrong in leave-one-run-out), the dev progress metric,
   the production scope and approval for live runs. Each one changed the outcome here.
2. Baseline every model (old and new, both backends) on the current prompt, on dev. A holdout scored now counts as
   its one use; Gemini's holdout here was used twice.
3. Compare pairs on the same cases: rank correlation, mean p per label, which cases one model passes and the other
   asks, paired bootstrap over runs. Do error analysis only on the cases where models disagree.
4. Before rewording, research the model: its official prompting guide and release notes (context7 or firecrawl), and
   reports from people who already prompt that version. Cite what you used in the round's error analysis. Have
   `agent-engineer:agent-reviewer` review each new wording before its live run; pr_risk skipped both steps.
   Reword per backend through `DecisionRequest.variants`, on dev only, about 3 rounds per model. Each round is an arm in
   the suite's runner with a `RUNS.md` line.
5. Pick the cutoffs (and `compare.mjs --realized`'s back-off) on dev, freeze them with the prompt, check the holdout
   once, then wire production. Cutoffs picked on the pooled data make its wrong count in-sample.
   For a deterministic model, keep the margin to the nearest negative above the replay shift measured for that model;
   compare old and new models at an equal margin, since a tighter margin buys automation. Report the out-of-sample
   wrong count at the dev-frozen cutoffs next to the in-sample one.
6. Score only what production sends: share the "always ask" filter between the hook and the eval (`alwaysWalked`
   in `apply-decision.ts`). Otherwise cases the model never sees inflate the rate.
7. Prove the eval measured production: hash each production request body and match it against the hash recorded per
   case (723/723 here). It is cheap and catches drift between the hook and the eval's request builder. The script
   is still local: `plugins/code-review/evals/apply-decision/local/prompts-b/equivalence.mjs` (not in R2 yet).
8. Pin the model per decision in `register.ts` (`measuredModels`), whatever the options name. Other decisions in the
   plugin stay on the model their cutoffs were measured on. Letting a user-picked model through gives it cutoffs
   measured on another model, and a user who pins the old default cannot be told apart from the default.

## Pitfalls

- `opp` exists only in zsh. A bash script that calls it gets nothing, and `claude -p` then runs on the session's own
  account. Read the eval token in the zsh caller and pass it into the script's environment.
- Parallel runs launched in the same millisecond overwrote each other's answer files; `fe-eval.mjs` now adds the set and
  process id to the file name.

- `hooks/decision.ts` and `hooks/providers/*` are hand-copied into six plugins; `verify-plugins.mjs` fails when one
  copy drifts, so change all six together.
- The runners record no token usage, so cost stays unknown; say so. Their latency (and the p50/p90 `compare.mjs`
  prints) is timed around the client's rate limiter, so it includes queue wait.
- The Gemini key is read from `GEMINI_DECISIONS_API_KEY`, then `GEMINI_API_KEY`.
- Write model answers inside the suite's `local/` so `pnpm eval:data push` carries them. Here they first went to the
  ignored `evals/.results/`, outside the pinned root, and had to be copied into `local/answers/`.
- Confirm API behaviour (confidence, probabilities, option limits) in the provider's docs before relying on it: it
  changed between Gemini v1 and v2.
