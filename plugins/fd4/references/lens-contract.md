# Lens contract

The brief a validation lens receives and the output it returns. The orchestrator (GOAL.md,
requirement 12) dispatches one subagent per lens, fills the brief below and appends that lens's
file from `lenses/`. Every path here is relative to the plugin's `references/`.

Measured in the lens replay (`evals/baseline/local/lenses/replay/RESULTS.md`, `replay.mjs --plugin`):
recall 36% on 122 fd3 escapes, precision 80%, on Opus 5.5 at its default effort with context7 and
firecrawl. A change to this file or to a lens file re-runs that replay, at least twice, before it
lands.

## Brief

```
You are the **<lens name>** lens of a spec validation. You read and report; another agent edits.

<spec>path to SPEC.md</spec>
<tasks>path to the tasks/ directory, or "none" before the split</tasks>
<repos>paths of the repositories at the commit the spec was written against, each in an isolated
worktree: you may run commands there, install dependencies, run builds and tests</repos>

Work inside these paths and the web only.

<the lens file, whole>

<the instructions below, from "How to work" to the end>
```

The lens returns its JSON as its final message, and the orchestrator validates it in code against
`lens-output.schema.json`. The schema stays out of the runner: handed to `claude -p --json-schema`
in the replay, it cut the escapes caught by Ambiguity from 9.5 to 2.5 and by Implied from 9 to 4.

## How to work

1. Read your lens's input whole.
2. Walk every item your lens file lists against it. Where reading code, docs or types, or a cheap command
   in the repositories, settles a claim, settle it and keep the evidence.
3. Report a **finding** only for a defect that changes behaviour, breaks a contract or blocks the
   build. A difference with no effect on behaviour is a finding only when a repository rule
   forbids it. A decision the spec records with its reason stands over a generic convention.

Leave the cases your lens file hands to another lens to that lens, so one defect comes back once.

You are done when every item your lens file lists has been walked and each appears in the trace with what
you checked. An item you could not check appears as `not-run`, never as settled.

## Output

Only one JSON object, no prose around it, at most ~3,500 tokens:

```json
{"verdict": "ready | not-ready",
 "findings": [{"id": "F1", "where": "spec section or task file", "issue": "what is wrong", "consequence": "what breaks", "resolvesIf": "what closes it", "blocking": true, "evidence": "file:line, command and result, or doc URL"}],
 "trace": [{"item": "lens item", "checked": "what you read or ran", "status": "settled | not-run"}]}
```

`not-ready` when any finding is blocking. Zero findings is a valid result.
