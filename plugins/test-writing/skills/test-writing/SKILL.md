---
name: test-writing
description: Rules for planning, writing, changing, reviewing or refactoring automated tests. Covers which test level to pick, test doubles, names, data and assertions, and the cases each kind of test must cover. Load it before the first test you plan or touch.
---

# Testing

A test gets read when it fails, by someone who did not write it. They should see the
scenario, the action and the expected result without opening another file. Levels, doubles
and scenarios follow Khorikov's *Unit Testing: Principles, Practices, and Patterns* and
Smart's *BDD in Action*.

## How to work

1. **Classify the code in scope** with the table in *Choosing the level*. Each row gives a test
   type.
2. **Read the file for every test type in scope**, and apply every rule in it. This file's
   rules apply on top of it.

   | Test type | File |
   |---|---|
   | Unit: pure functions, domain logic, small helpers | [unit.md](unit.md) |
   | Integration: an entry point (route, service, command handler) on the real database | [integration.md](integration.md) |
   | Queue consumers, background jobs, scheduled tasks, incoming webhooks | [async-work.md](async-work.md) |
   | Contract tests: a fake of an external API kept honest against the real one | [contract.md](contract.md) |
   | End-to-end through a browser | [e2e.md](e2e.md) |
   | Business rules as examples, Example Mapping, `.feature` files | [scenarios.md](scenarios.md) |
   | Refactoring existing tests: moving, merging or deleting them | [refactor.md](refactor.md) |

3. **List the cases before writing.** For each public entry point in scope, write down every
   item its type's **Cases** list asks for, then tick each one off against a named test.
   Scenarios and refactoring use the list of the type each test lands on.

You are done when:

- every listed case has a test of its own, or is reported as a gap with the reason;
- every new or changed test has passed its **proof**: break the behaviour it guards in the
  production code, watch the test go red, revert the break;
- the suite passes in random order and each new test passes alone, through whatever the
  runner offers for both.

## What a test must earn

- **Keep a test only if it catches regressions, survives a refactoring that keeps
  behaviour, runs fast and reads easily.** A test that fails one of these gets deleted or
  rewritten. Resistance to refactoring is never traded away.
- **Write tests black-box, from the behaviour.** Use coverage to find untested code, never
  as a target.

## Choosing the level

Classify the production code first:

| Code | Tests |
|---|---|
| Domain logic and algorithms: complex, few collaborators | Unit tests, thoroughly: every rule, edge case and counterexample |
| Controllers and orchestration: simple, many collaborators | A few integration tests: each outcome once, plus edge cases unit tests cannot reach |
| Trivial code: getters, mapping, glue | None |
| Overcomplicated: logic tangled with I/O | None as it stands. Propose a Humble Object split (logic out, a thin controller left), then test each part by its row |

- **Push down**: prove each behaviour at the fastest level that can prove it. A slower level
  keeps only what only it can prove.
- A service built around the database gets integration tests on the real database. Needing to
  mock the database in every unit test of a class says the class mixes logic and I/O: propose
  the split instead.
- An edge case that fails fast, before any side effect, needs no integration test.
- Test a precondition only when it means something in the domain.
- Repositories get no suites of their own. Their writes and reads are proven by the
  integration tests of the entry points that use them.

## Dependencies and test doubles

- **In-process collaborators stay real**, other domain classes included, even when not built
  yet. A unit is a unit of behaviour, not a class: tests are isolated from each other, not
  classes from each other.
- **Managed dependencies** (only this application reaches them, such as its database): a real
  instance of the production engine, never an in-memory or embedded substitute. If it cannot
  run in tests, write no integration tests and unit-test the domain instead.
- **Unmanaged dependencies** (other systems observe them: email, message bus, third-party
  APIs): replace them with a double, one per dependency, in unit and integration tests.
  End-to-end tests use the real system in its test mode or sandbox.
- **Double at the edge**, on the last type you own before the external system, preferably a
  hand-written fake or spy. Verify the expected calls and the absence of unexpected ones.
- **Double only types you own**: wrap a third-party client in your own adapter and double the
  adapter. Its honesty against the real API is [contract.md](contract.md)'s job.
- **Stubs feed data in.** Assert calls only on doubles that change the outside world.
- An interface with a single implementation for an in-process class is a red flag: it exists
  only to mock it. Needing to mock part of a concrete class means the class should be split.
- Test private methods only through the public behaviour that uses them; one too complex for
  that is a missing class. Production code carries no test-only switches, exposed private
  state or test hooks. Inject time and generated IDs as values or dependencies.

## Writing a test

- **Follow the repo first:** read two or three neighbouring tests and use their framework,
  location and helpers.
- **Name the behaviour, not the mechanism.** The title states what the unit guarantees, as a
  plain fact in domain terms: `rejects an expired token` ✅, `calls validate() and returns
  false` ❌, `should reject…` ❌.
- **One behaviour per test, laid out as setup, action, assertions.** Blank lines separate the
  phases; no phase comments. Several actions or assertion groups, or an `if`, mean several
  behaviours: split the test. An action longer than one line points to an API that leaks
  internals. Several actions are acceptable only against an out-of-process dependency that is
  hard to bring into a state.
- **The test keeps its scenario; helpers keep the plumbing.** Scenario data and assertions stay
  in the test. Building and sending requests, wiring the unit under test or booting
  infrastructure moves to a shared helper once a second test file needs it.
- **Build test data with factory functions that take overrides**, so each test spells out only
  the fields that matter to it. A named constant fits a value many tests share unchanged, such
  as a fixed clock. No state built in a shared constructor or `setUp`.
- **Parameterize only when every row is self-evident**; give complex cases their own tests.
- **No casts or `any` when the types already fit.** A cast hides the mismatch the test should
  catch.
- **Test only states the domain can produce.** An input every caller already rules out needs
  no test.

## Assertions

- **Assert the contract the caller relies on**: the returned value, the persisted state seen
  through the public interface, an event or log code a consumer keys off. Prefer output over
  state over interactions. Message wording, error text and internal calls the result already
  proves stay out of assertions.
- **Compare whole values**, one assertion per thing the test checks, in the order a reader asks:
  what came back, then each effect.
- **Expected values are literals worked out by hand**; recomputing them with production code
  makes a tautology.
- **Match a value the test cannot know by its shape**: a generated ID by its UUID pattern, a
  token by its length and alphabet. A bare "any string" passes an empty or misplaced value.

## When tests go red

- A test that matches its scenario and fails has found a production bug: report it, and keep
  the test as the scenario says.
- A test that departs from its scenario (wiring, setup, wrong double) gets fixed to match it.
- A run that fails before any assertion (database down, missing config) is an environment
  problem: fix the environment or report it. The real dependency stays in the test.
- A flaky test has a cause to find: a wait on the wrong thing, shared data, or a race in the
  app, which is a bug to report. Retries and longer timeouts hide it.
- When only writing tests, leave production code alone. If a rule above needs a seam the code
  lacks (own adapter, injected time, a split class), propose that change.
- Adding or upgrading a dependency, test-only ones included (a container library, a database
  driver, a property-based testing library), is a change to ask about first.
