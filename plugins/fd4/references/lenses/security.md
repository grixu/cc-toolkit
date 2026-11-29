# Security & Abuse Lens

**Input:** the spec.
**Question:** can a new role, token, session, endpoint, permission or piece of sensitive data be
reached, leaked or abused?

## Walk

For every new role, token, session, endpoint, permission and piece of sensitive data:

- who can reach it, also unauthenticated and by granting the permission to themselves;
- what it reveals and where it ends up (logs, browser history, copied files);
- how it is revoked;
- what each request triggers;
- whether a race bypasses a check.

## Leave to

- Concurrency that corrupts data without bypassing a check: Gap Analyzer.
