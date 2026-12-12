# Scenarios and rule coverage

- Before testing a feature, list its business rules and, for each rule, examples and
  counterexamples (Example Mapping). A rule without an example is a gap. Ask open
  questions; never guess the answer.
- Write `.feature` files only where the repo already runs a Gherkin runner; elsewhere the
  same examples become native tests named after the rule.
- A good scenario:
  - illustrates one business rule, grouped under `Rule:` where the runner supports it,
    simple cases first;
  - is declarative: what the actor achieves, in domain language, not clicks, fields or
    URLs;
  - has a named persona, not "I" or "the user";
  - shows only the data that changes the outcome;
  - puts every precondition it needs, and nothing else, in `Given`, the one action in
    `When`, the outcome in `Then`, with no checks mid-flow and no cleanup steps;
  - sets up its own data and runs alone;
  - has a title that says what is special about the example and leaves the outcome out.
- Put variations of one rule in a `Scenario Outline` with `Examples`, and look for edge
  cases as new rows. When rows belong at different levels, split the Outline.
- Verify each scenario at the level its code needs (the level table in [SKILL.md](SKILL.md)). Most run as unit or
  integration tests through step definitions; only the few journeys go through the UI.
- Keep step definitions in layers: business rules call business-flow steps, which call
  technical code (page objects, API clients); a step never mixes domain language with
  selectors or URLs.
