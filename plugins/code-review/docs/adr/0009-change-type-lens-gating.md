# A decision model types source files, and lenses skip the types their rules cannot judge

Status: accepted

Builds on [0002](0002-active-lens-set-and-standards.md). The active lens set was decided by path
alone: file kinds (`source`, `test`, `iac`, `policy`) and the skip list settle documents, config
data, lockfiles, pipelines and infrastructure code. Paths cannot say what a `source` file is: a
`vite.config.ts`, a migration and a Vue component edited only in its template all reach every
craft and judgment lens, and each Scanner spends a run writing that nothing applies.

A review with a decision backend set now calls the mod tool `change_types` once, after the file
kinds, with the `source` files. A decision model (Jev or Gemini Decision) reads each file's path,
diff and first 60 lines and answers binary questions; `typesOf` turns them into **change types**:
`frontend`, `backend`, `database`, `tooling`, `migration`, `presentation-only`. The lens matrix in
`references/review-setup.md` takes a file away from a lens only for a narrowing type:
`presentation-only` from `correctness`, `security` and `assumptions`; `tooling` and
`presentation-only` from `performance`; `migration` from `objects-patterns`.

**Fail-open.** The only error that costs findings is a wrong exclusion, so a narrowing type needs a
confident yes on itself and a confident no on what would make the file matter to the lens it
leaves: `tooling` needs no on frontend, backend and migration; `presentation-only` needs no on raw
HTML output, and both are asked only when the model sees the file's whole diff (none for named
paths or an untracked file, none past the diff budget). A missing answer, a failed request or an unavailable tool narrows nothing.

**Area types exclude nothing.** Every lens has rules for both UI and server code (`performance` has
`wasted-render` and `n-plus-one`), so `frontend`, `backend` and `database` are recorded in
`scope.json` for later tuning and never move a file.

**Paths stay where they decide.** Tests, IaC, pipelines and skipped files keep their path rules,
and are never sent to the model: those rules are deterministic and cost no call.

**One setting.** The existing `decision_backend` option and its keys drive both tools; `off`
reviews exactly as before and sends nothing.

## Considered options

- **Classify the whole change, not each file** — rejected: lens `<files>` lists are per file, and a
  change mixing a template edit with a handler would get one answer for both.
- **Exclude tests from `security` and `assumptions`** — rejected: a real key in a fixture is a
  `secret-in-source` finding, and `security` on tooling would miss the same in a config module.
- **Exclude `tooling` from `objects-patterns`** — rejected after a full replay of a recorded review:
  both backends typed a skill's own script (`scripts/check.mjs`) as tooling at p 0.88–0.98, and
  that file held the lens's only finding, a `data-clump`. Whether a script ships with the product
  is a repository fact the file does not show.
- **Exclude by the frontend/backend split** — deferred until recorded runs show which lenses never
  find anything on one side.

## Consequences

- The threshold (0.8 for both backends) comes from 30 hand-written cases in `evals/change-types/`,
  where neither backend made a wrong exclusion between 0.6 and 0.95. Real recorded files would
  make it firmer.
- Under Codex there is no mod, so nothing is narrowed.
