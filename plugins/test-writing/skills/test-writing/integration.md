# Integration tests

An **integration test** drives one entry point of the application (an HTTP route, a service
method, a command handler) with every in-process layer real and the application's own database
running on its production engine. Only systems other parties observe are replaced, at the edge,
by doubles of types the application owns.

The entry point stays thin: its decisions are pure functions tested by [unit.md](unit.md), so its
integration tests cover each outcome once, not each case of a decision.

## Rules

1. **Real inside, doubles at the edge.** The framework, configuration, services, repositories and
   database run as in production. Each outside system is reached through the application's own
   adapter, replaced by a fake that records what it received and returns canned answers, or by a
   small local server that speaks the real API when the app reaches it over the network.
2. **Black box.** A test touches the application only through the entry point under test and the
   doubles. It reads the database through no back door. An effect the application keeps to
   itself shows through a **follow-up request** through the public interface: the order now reads
   as paid, the token just used is now refused.
3. **The action in the test.** The request or call under test is written out in the test, with
   its inputs, so the test reads as what it sends. Helpers only arrange.
4. **Arrange through the front door.** Reach every state the way production does: through the
   application's own entry points, and through what the doubles hold or send (a webhook the fake
   signs). Rows inserted directly are a last resort for states no entry point creates.
5. **Clean, known start.** Each test clears the data it depends on at its start, so a leak from an
   earlier test fails where it starts rather than three tests later. Setup, action and
   assertions run in their own transactions.
6. **Time is controlled.** The test fixes the clock the application reads, through an injected
   clock or the runner's clock control, and writes out the values it produces.
7. **One configuration per file.** A case that needs a setting changed or unset gets a file of
   its own, with the application started that way.
8. **Work after the answer.** Wait for its effect with an assertion that retries until it holds.
   Where it should do nothing, first prove the work has finished (a signal the app already gives,
   or a follow-up request), then check that no double received anything.

## Cases

For each entry point, a test for each of these that applies:

- **Every outcome once**: each status code or kind of answer, with what each double received and
  what a follow-up request shows, including a call that changes nothing (an unknown ID, an order
  no longer pending). Each further reason for the same outcome is tested where it is decided.
- **An outside system failing**: its double answering an error or timing out, what the caller
  gets, and what was left written.
- **Repeats**: the same call twice (a double click, a retried request), and a call after one that
  failed halfway.
- **Concurrency guarantees** the code makes: two simultaneous calls that may produce only one
  effect (one order, one charge) produce one.
- **Time passing**, for an answer that depends on it: one example on each side. The exact edges
  belong to the pure function that decides them.
- **Every setting this layer reads**, set and unset. A setting passed on to a deeper function is
  tested there.
- **Queries whose filtering matters**: the boundary rows a filter includes and excludes, when the
  filter lives in the query rather than in code a unit test reaches.
