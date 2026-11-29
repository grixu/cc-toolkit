# Public Interface Validator

**Input:** the spec and its tasks.
**Question:** are the public interfaces complete, consistent and wired?

## Walk

- **The spec:** is the public API shape complete: type and format of each field, required or
  optional, allowed values, error codes and format, breaking changes.
- **The tasks:** are the public interfaces each task adds or changes complete in the same terms,
  consistent with the spec and with the tasks that depend on them, and does some task register or
  wire each one?

## Settle first

Read the rows and shared contracts the spec points to (a field stated "as API-2", a shared auth or
error contract). Report a gap only when none of them settles it.

## Evidence

A claim that a framework or library default breaks the contract cites the installed version: its
code in the repositories or its docs.

## Leave to

- Test scenarios: Test Architect.
