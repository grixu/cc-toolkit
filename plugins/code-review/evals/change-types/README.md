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
node plugins/code-review/evals/change-types/run.mjs --score plugins/code-review/evals/.results/change-types/baseline/answers.gemini.jsonl
```

Keys come from `TYPESAFE_API_KEY`, or `GEMINI_DECISIONS_API_KEY` / `GEMINI_API_KEY`. Answers go to
the ignored `evals/.results/change-types/<tag>/`; `--score` re-reads them without calling a model.
The output is a sweep: per threshold, the wrong exclusions (with case ids) and how many of the
labelled narrowings it found, then every case's probabilities.

## Baseline (2026-12)

Both backends, 30 cases, 14 labelled narrowings: no wrong exclusion at any threshold from 0.6 to
0.95. At 0.8, the shipped `CONFIDENT`, Jev found 13 and Gemini 14. Before `tooling` required a
confident no on `migration`, Gemini typed migrations as tooling up to p 0.79.
