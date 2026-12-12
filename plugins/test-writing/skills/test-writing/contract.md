# Contract tests

A **contract test** checks that a double of an external system behaves like the real system, for
the parts the application relies on. Integration tests use the double every run; the contract
test keeps it honest.

## Rules

1. **Every double of an external system has a contract test.** The same set of cases runs against
   the application's adapter talking to the provider's sandbox and against the double. When they
   disagree, update the double, then the code that relied on the old behaviour.
2. **Check shape, not data.** Assert the fields the adapter reads, their types and the status
   codes it maps. Values in a live response change by themselves.
3. **Run on a schedule, apart from the per-commit suite.** A contract test is slow and touches the
   network. A failure opens a task (and often a conversation with the provider); it leaves the
   build green.
4. **Use the provider's sandbox or test instance.** Production only when there is no alternative,
   with harmless calls and the provider informed.
5. **Recorded responses come from the provider.** A fixture recorded from a real response carries
   its source and date, and gets re-recorded rather than edited by hand. Secrets are scrubbed
   before it is saved.
6. **Consumer-driven contracts are for providers you own.** When the provider is your team's or a
   sibling team's service, share the consumer's expectations with it so its build runs them. A
   third-party API you do not control gets rules 1 to 5 instead.

These rules override two general ones: a contract test may be slow, and its expected values are
shapes taken from the real system, not literals worked out by hand.

## Cases

For each adapter, a test for each of these that applies:

- **Success**: every field the adapter reads exists, with the type it expects.
- **Each error the adapter maps** (validation, authentication, not found, rate limit, server
  error): a real response whose shape the adapter parses.
- **Pagination, an empty result, and optional or nullable fields** the adapter handles.
- **The outgoing request**: the sandbox accepts the headers, authentication and body the adapter
  sends.
- **Idempotency and retries**, where the adapter relies on them.
