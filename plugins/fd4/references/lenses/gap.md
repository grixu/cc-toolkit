# Gap Analyzer

**Input:** the spec.
**Question:** what does the spec's goal require that the spec leaves out?

## Walk

- Every entity through its states and events, including other actors' events: a second actor at
  the same time, a concurrent write, expiry and refresh, a dependency failing, two decisions acting
  at once (a rescheduled slot while a confirmation mail is pending).
- Every goal the user can see: it has its own acceptance criterion.

## Leave to

- Wording read two ways: Ambiguity Mapper.
- Unstated premises: Assumption Excavator.
- Access and abuse: Security & Abuse Lens.
