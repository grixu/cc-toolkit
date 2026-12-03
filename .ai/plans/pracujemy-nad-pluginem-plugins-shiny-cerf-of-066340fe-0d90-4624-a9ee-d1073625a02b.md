# code-review: change types gate which files each lens reads

## Context

Every review sends almost every judged file to every Lens. A test-only, tooling-only or
migration-only change still dispatches `security`, `objects-patterns`, `correctness`,
`assumptions`, and so on, whose rules are N/A there; each such Scanner burns a full run
to write "nothing applies". Goal: classify each changed file into a **Change type**
(frontend, backend, database, tooling, …), map each Lens to the types its rules can
fire on, and stop sending a Lens the files outside its types. A Lens left with no files
is inactive, so its Scanner never starts.

Today's gating is mechanical, by path (`references/scope.md` → *File kinds*:
`source | test | iac | policy`, plus skipped files). It already settles docs, config
data, lockfiles, generated output, CI workflows and IaC. What paths cannot settle is
what a `source` file *is*: UI, server, migration, build tooling. That is the part the
decision model answers.

Decisions taken with the user:
- **Switch:** the existing `decision_backend` option (off / auto / typesafe / gemini)
  and its keys turn on both the walk decision and type gating. Off or no key → every
  Lens runs as today.
- **Stance: conservative (fail-open).** A file leaves a Lens only when the model is
  confidently sure it is of a type that Lens excludes. Uncertain, failed or missing
  answer → the file goes to every Lens as today.

## Change types

| Type | Decided by | Meaning |
|---|---|---|
| `docs` | path (skipped kind) | Markdown, prose, ADRs |
| `config` | path (skipped kind) | static settings, `.env`, JSON/YAML data |
| `dependencies` | path (skipped kind) | manifests and lockfiles |
| `generated` | path (skipped kind) | `dist/`, `*_pb.*`, generated `.d.ts` |
| `cicd` | path (`policy` kind, pipeline files) | CI workflows |
| `access-policy` | path (`policy` kind, the rest) | rego, cedar, RBAC, CODEOWNERS |
| `infra` | path (`iac` kind) | Terraform, Docker, Helm, compose |
| `tests` | path (`test` kind) | tests, fixtures, test helpers |
| `frontend` | model | code that runs in the browser or renders UI |
| `backend` | model | server code: handlers, services, jobs, queues |
| `database` | model | migrations, schema, ORM models, query code |
| `tooling` | model | build, bundler, lint and test config modules; dev scripts; codegen |
| `presentation-only` | model | a change in a UI file that touches only markup, styling or visible text |
| `shared` | default | source the model leaves unclassified (libraries, domain logic) — every Lens reads it |

A file can carry several model types (a Nuxt page that queries the DB is `frontend` +
`database`). `presentation-only` is a property of the file's *diff*, not of the file.

## Lens × type matrix (conservative)

A Lens reads a file unless the file's types are **all** in that Lens's exclude list.
Existing path rules (skipped files → coherence/spec/hookify; policy → security/
assumptions/coherence; `objects-patterns` off on IaC; `performance` off without source)
stay as they are; the table only adds exclusions for `source` and `test` files.

| Lens | New exclusions |
|---|---|
| comments, readability-tests, simplicity-types, naming-module | none |
| correctness | `presentation-only` |
| security | `tests`, `tooling`, `presentation-only` (unless the diff adds raw-HTML output — the question below asks this) |
| performance | `tests`, `tooling` |
| objects-patterns | `tests`, `tooling`, `database`-only migrations |
| assumptions | `tests`, `presentation-only` |
| coherence, spec, hookify, codex, omp | none |

Frontend vs backend alone excludes nothing (each Lens has rules for both); the split is
recorded so the matrix can be tightened later with measured data.

> Changed during implementation: the shipped matrix (`references/review-setup.md`) is narrower.
> `tests` excludes nothing (a real key in a fixture is a `security` finding), `security` keeps
> `tooling` (secrets in config modules), `assumptions` keeps `tooling` (option semantics are its
> subject). `database`-only migrations became a model type, `migration`. Shipped:
> correctness/security/assumptions skip `presentation-only`; performance skips `tooling` and
> `presentation-only`; objects-patterns skips `migration` (`tooling` dropped after a replayed review lost a real `data-clump` in a skill script both backends typed as tooling). Only `source` files are
> sent to the model; path kinds are not turned into types.

## Implementation

- [x] **Mod tool `change_types`** — `hooks/change-types.ts` (questions, thresholds,
  `typesOf(answers)`), registered in `hooks/register.ts` beside `apply_decision` under
  the same `enabled(options)` + `hasAnyKey` gate, tool id
  `mcp__code-review__change_types`. Reuse as-is: `ask`, `limiter` (`hooks/decision.ts`),
  `chooseBackends`, `createProvider`, `providerKeys`, `CHOICE_NEEDED`
  (`hooks/providers/index.ts`), `cut`, `excerptAround` (`hooks/apply-decision.ts`), and
  the `run`/`readScope` helpers in `register.ts` (factor them out of `decideWalk` only as
  far as both tools need). Do not edit `decision.ts` or `providers/` (shared copies
  across plugins).
  - Input: `checkout`, `diff_args` (left out for a paths review), `files` (the `source`
    paths only), `changed_files`. (Changed: no `kind` field, since only `source` is sent.) Optional `backend` after a `Backend choice needed:` result.
  - Per file, one request: `path`, the file's diff (`git diff … -- :(top,literal)<path>`,
    cut to the budget), the first ~60 lines of the file (imports tell UI from server),
    and the list of all changed paths. Binary questions: `frontend`, `backend`,
    `database`, `tooling`, `migration`, `presentation_only`, `raw_html_output`; `tooling`
    also needs a confident no on `migration` (Gemini typed migrations as tooling up to 0.79). Concurrency 4, same
    as `apply_decision`.
  - A type counts at `p ≥ CONFIDENT` (start 0.8; per-backend thresholds after the eval,
    as `THRESHOLDS` in `apply-decision.ts`). A failed file returns `types: []` and
    `reason`, which reads as `shared` (every Lens).
  - Output JSON: `{ backend, model, files: [{ path, types, p, reason? }] }`.
- [x] **Matrix as data** — the exclude table lives in `references/review-setup.md`
  (*The active lens set*), next to the existing gates; the tool returns types only and
  never decides lenses, so the matrix has one home and Codex reads the same text.
- [x] **`start-cr` Step 1/2b** (`commands/start-cr.md`): after file kinds, when
  the tool is present (it registers only with a backend and a key, so the skill never reads
  the option), call it once; on
  `Backend choice needed:` ask the user and call again. Absent tool or
  `Change types unavailable:` → no type gating, one line in the Tally. Step 2b applies
  the matrix when cutting each Lens's `<files>`; a Lens emptied by it is inactive with
  the reason `<lens> — <types> files only` (e.g. `security — tests and tooling only`).
- [x] **`cr-prepare`** (`skills/cr-prepare/SKILL.md`): same call, headless — on
  `Backend choice needed:` it does not ask; it skips gating and records why (it asks
  nothing by contract). `scope.json` `files[]` gains `types`; `lenses.inactive` carries
  the new reasons.
- [x] **Report** (`references/merge-contract.md`, Tally): one clause
  `Change types: <backend> — N files classified, K lens runs skipped`, or
  `Change types: off` / `unavailable: <reason>`.
- [x] **Codex host** (`codex/host.md`): mods do not run under Codex, so no type gating
  there — one line.
- [x] **Config** (`.claude-plugin/plugin.json`): retitle `decision_backend` to
  "Decision backend" and say in its description that it also classifies changed files
  to skip lenses, sending each file's diff to the chosen service. `hooks/hooks.json`
  description: name both tools.
- [x] **Docs**: `CONTEXT.md` — new term **Change type**, update **Active lens set**;
  `references/scope.md` — a short *Change types* subsection after *File kinds* pointing
  to the path→type mapping; new `docs/adr/0009-change-type-lens-gating.md` (numbered 0009 after the merge: main took 0008 for the tests lens)
  (why model + path, why fail-open, why no frontend/backend exclusion yet); `README.md`
  section; `CHANGELOG.md` `[Unreleased]` → Added. No version bump. Also the docs site pages
  (`docs/src/content/docs/plugins/code-review/` and `pl/`), per `.claude/rules/docs.md`.
- [x] **Unit tests** `tests/change-types.test.ts`, modelled on
  `tests/apply-decision.test.ts` / `tests/register.test.ts`: path kinds map without a
  call; threshold edges; failed request → `types: []`; `Backend choice needed:` path;
  registration only when enabled and a key exists.
- [x] **Threshold eval** `evals/change-types/` modelled on `evals/apply-decision/`
  (`cases.mjs`, `run.mjs`; the sweep lives in `run.mjs --score`, no `metrics.mjs`): 30 labelled files from real repos (Vue/Nuxt
  components, Nitro/Nest handlers, migrations, vite/eslint configs, scripts, a
  template-only diff). Pick per-backend `CONFIDENT` that puts **zero** files in a wrong
  exclusion; that is the only error that costs findings. Result: 0 wrong exclusions for both
  backends from 0.6 to 0.95; `CONFIDENT` stays 0.8 for both.

## Verification

- `node scripts/verify-plugins.mjs`, `claude plugin validate plugins/code-review`,
  `claude plugin test plugins/code-review` (the `verify` skill runs all three).
- `pnpm dlx tsx`/the runner the eval README names for `evals/change-types/run.mjs`
  with a TypeSafe or Gemini key; read the confusion per type.
- Done: verify-plugins, validate, 29 mod tests, docs build, both eval runs, a live
  `classifyChange` smoke on this repo's files. Not done: the `/start-cr` and `cr-prepare`
  end-to-end runs below (need a new session with `decision_backend` set).
- End-to-end: on a scratch branch with (a) a test-only change, (b) a vite config +
  script change, (c) a template-only `.vue` change, (d) a Nitro handler change, run
  `/start-cr` with `decision_backend` set: (a)–(c) show the expected inactive Lenses
  and reasons in the Tally, (d) runs the same set as with `decision_backend: off`.
- Run the headless track (`cr-prepare`) once and check `scope.json` `files[].types`
  and `lenses.inactive`.
- After real use, compare lens runs and tokens before/after with the `fd3-run-metrics`
  skill.
