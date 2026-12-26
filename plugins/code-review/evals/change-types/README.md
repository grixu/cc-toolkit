# Change types evaluation

This suite measures whether a decision model types changed source files well enough to take them
away from lenses. The questions and `typesOf` live in `hooks/change-types.ts`; the cases in
`cases.mjs` are hand-written files shaped on Vue/Nuxt, Nest, Express, Django and Node projects,
each labelled with the narrowing types (`tooling`, `migration`, `presentation-only`) it must get.
A narrowing type a case does not list is a wrong exclusion: the one error that costs findings.

Run it from the repository root:

```sh
node plugins/code-review/evals/change-types/run.mjs --backend typesafe --tag baseline
node plugins/code-review/evals/change-types/run.mjs --backend gemini --tag baseline
node plugins/code-review/evals/change-types/run.mjs --score plugins/code-review/evals/change-types/local/models/answers/baseline/answers.gemini.jsonl
```

Keys come from `TYPESAFE_API_KEY`, or `GEMINI_DECISIONS_API_KEY` / `GEMINI_API_KEY`. `--prompts gd<n>` / `jv<n>` replays a
reworded arm from `prompts-*.mjs` (`current` asks the shipped wording). Answers go to the ignored
`local/models/answers/<tag>/`; `--score` re-reads them without calling a model.
The output is a sweep: per threshold, the wrong exclusions (with case ids) and how many of the
labelled narrowings it found, then every case's probabilities.

## Baseline (2026-12)

Both backends, 30 cases, 14 labelled narrowings: no wrong exclusion at any threshold from 0.6 to
0.95. At 0.8, the shipped `CONFIDENT`, Jev found 13 and Gemini 14. Before `tooling` required a
confident no on `migration`, Gemini typed migrations as tooling up to p 0.79.

## Models (2026-12)

`change_types` moved from `jev-1.14.0` and `gemini-decision-1` to `jev-1.16.0` and
`gemini-decision-2`, each with its own wording (`CHANGE_VARIANTS`, from `prompts-jv1.mjs` and
`prompts-gd5.mjs`) and `CONFIDENT` 0.6. The threshold is the lowest on a 0.60–0.95 grid with no
wrong exclusion and every negative at least 0.05 from flipping. Besides these cases, each arm was
replayed on the decision calls of past reviews and scored by blind-labelled removed pairs: the new
model had to remove at least as many correct and at most as many wrong lens–file pairs as the old
one at its own threshold. With the shared wording both new models read a framework config the app
loads at startup as tooling, which held them above 0.75; the reworded arms cleared it. The held-out
replay, scored once after freezing both arms, had no wrong exclusion.
