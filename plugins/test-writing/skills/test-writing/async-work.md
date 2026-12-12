# Queue consumers, jobs and scheduled tasks

Work that runs outside a request (a message consumer, a background job, a scheduled task, an
incoming webhook) is delivered **at least once**, can be retried, and can stop halfway. Its tests
prove it stays correct when that happens.

## Rules

1. **Call the handler as the transport would.** The test invokes the consumer's or job's handler
   directly with a message or payload shaped as the broker or scheduler delivers it, on the real
   database, as an integration test ([integration.md](integration.md)). The transport's wiring
   (subscription, routing, the schedule itself) gets one test, not one per case.
2. **Time is an input.** The job reads the time from an injected clock, and the test fixes it. The
   schedule's arithmetic (time zones, daylight saving, month ends) is a pure function with its own
   unit tests.
3. **Duplicates and redeliveries are states the domain produces.** Testing them is required, and
   a test may deliver the same message more than once: redelivery is the action under test.
4. **Outbound messages are effects.** What the handler publishes goes to a double at the edge,
   and the test compares the recorded list whole.

## Cases

For each handler, a test for each of these that applies:

- **The message once**: its effect, and what it publishes.
- **The same message twice**: one effect, and nothing published the second time.
- **Redelivery after a crash mid-handler**: the second delivery completes the work without
  doubling what the first one wrote.
- **A transient failure**: the handler signals retry, and the retry succeeds with a single
  effect.
- **A poison message**: it ends in the dead-letter path, and the next message is still handled.
- **Transactional outbox**, where used: a rolled-back write leaves no outbound message; a
  committed one leaves exactly one.
- **A second run of a scheduled job for the same window**: nothing changes.
- **A run that stopped halfway**: the next run finishes from where the state shows, with no
  duplicate.
- **Ordering**, only where the code relies on it: messages arriving out of order end in the
  state the domain expects.
