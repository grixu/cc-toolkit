# End-to-end tests

An **end-to-end test** drives a real browser through the whole application as a person would: a
production build with its real configuration, services and database, and the real outside
systems in their test mode or sandbox. No part of it is a double. A test of browser-side code
with its dependencies mocked is a unit test, whatever its file is called.

End-to-end tests are the slowest and the fewest. **Push down** leaves here one journey per
critical flow and what needs a real browser.

**Never add the first end-to-end test, framework or configuration to a project that has none.**
A case only a browser could prove is reported as untested.

## Rules

1. **Whole application, no doubles.** The application runs from a production build and talks to
   each outside system's sandbox or test mode, so the run charges no real card and emails no real
   person. A flow through a system that offers neither is reported as untested end to end; its
   integration tests cover it with a double.
2. **Black box, as the user sees it.** Find each element by its accessible role, then label, then
   visible text. A test ID is the last resort for an element with no accessible name, and the
   missing name goes in the report. The test reaches the application only through the browser and
   its HTTP routes.
3. **Every wait is an assertion.** Use the framework's retrying assertions on the thing waited
   for. Fixed sleeps and "network idle" waits hide the real condition.
4. **The journey in the test.** Each navigation, click, fill and assertion sits in the test, in
   the user's order. Fixtures, helpers and page objects only arrange, find elements and act;
   assertions stay in the test.
5. **Arrange over HTTP.** Only the flow under test goes through the UI. Its starting state comes
   from the application's routes and from test data in each outside system's sandbox. One test signs in through the
   UI; every other starts signed in.
6. **Isolated data, clean start.** Every test works on records of its own, starts in a fresh
   browser context, and runs alone in any order. A flow spread across dependent tests becomes one
   journey.
7. **One journey per test**, from its start to its outcome, with one assertion per thing a step
   shows. This replaces the general rule of one behaviour per test.
8. **Time.** Move the browser's clock only for what the page computes itself, such as a
   countdown. A case that depends on the server's clock moves to an integration test.
9. **A retry is a failure to fix.** Retries run on CI only, with a trace recorded, and every
   flaky report gets its cause found.

## Cases

For each critical flow in scope, a test for each of these that applies:

- **The flow, once, to its outcome**: what the user sees at the end and what is still there
  after a reload.
- **One failure the user recovers from**, such as a declined payment followed by a good one.
- **What only a real browser proves**, where the flow depends on it: the first click after
  hydration, a redirect to a third party and back, cookies or storage across a reload or a second
  tab, focus and keyboard use, a layout that changes at a breakpoint.
- **Signing in through the UI**, once.
- **An accessibility scan** at each page the journey reaches, where the project already has the
  tooling.

Each validation message, status code and format is proved at a faster level.
