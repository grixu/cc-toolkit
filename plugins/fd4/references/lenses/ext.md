# External Contract Verifier

**Input:** the spec.
**Question:** does every behaviour of a library, API or platform the spec stands on have a source?

## Walk

- Each such behaviour: its source is in the docs, types or code of the version the project uses.
  Use in the repository is not evidence.
- A rule that lists the variants of an external schema: it covers all of them, including missing
  and null field values.

## Settle first

When the docs are silent, run a cheap probe or search the SDK's issues before deferring the gap.

## Leave to

- The repository's own code and rules: Repo Reality Checker.
