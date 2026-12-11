# Unit tests

A **unit test** calls one public entry point of a unit of behaviour (a pure function, a domain
object, a small helper) and checks what it returns or what state it ends in. Nothing in it leaves
the process.

## Rules

1. **Pure first.** Most of the implementation lives in pure functions, at every layer: domain
   logic, and the helpers of services, handlers and UI. Classes, I/O and framework code stay
   thin: they gather the input, call the pure function, and act on its output. What would make a
   function impure (the time, an ID, randomness) comes in as an argument.
2. **Input, call, output.** Each test builds the input, calls the entry point once, and compares
   the whole output. Both the input and the expected output are written out in the test.
3. **One example per test.** Each example differs from its neighbours in one visible way, and the
   test's name says what that difference guarantees.
4. **Tested directly.** A pure function with a real decision in it (a branch, a calculation, a
   parse) is tested by calling it, in its own module's test file, not only through its caller.

## Cases

For each non-trivial entry point, a test for each of these that applies:

- **Every branch**: one example per path through the code.
- **Every edge of a bound**: one example just inside, one exactly on it, one just outside.
- **Empty and full input**: an empty string, list or object, and one with every optional field
  set.
- **Values at a type's edge**: zero, a negative number, the longest allowed string, characters
  outside ASCII.
- **Every counterexample** of each business rule: an input the rule must reject or leave alone.

A trivial function (a one-line rename, getter or pass-through) needs no test of its own.

## Property-based tests

A **property** states what holds for every valid input, and a library generates the inputs and
shrinks a failure to a minimal counterexample. Use it beside example tests, never instead of
them: example tests keep the headline business rules and every pinned regression.

**Reach for a property** when the unit is pure (or has a small state model) and its rule is
general: parsers and serializers, normalizers, sorting and merging, money arithmetic, state
machines.

**Pick the property kind**, strongest first:

- **Round trip**: decoding what was encoded gives the input back.
- **Invariant**: something stays true after every operation (a total stays non-negative).
- **Postcondition**: the output has a checkable relation to the input (sorted output is a
  permutation of the input, in order).
- **Metamorphic**: a known change to the input gives a known change to the output.
- **Oracle**: the result equals that of a slower, obviously correct version.
- **Idempotence**: applying twice equals applying once. Weak alone: pair it with a
  postcondition.

**Rules for a property test:**

- **Its proof matters most**: a weak property passes on wrong code. Break the implementation on
  purpose and watch the property go red.
- **An oracle is simpler than the code under test.** One that repeats the production logic is a
  tautology.
- **Generators produce only domain-valid inputs**, built from the library's combinators.
  Filtering most generated inputs away starves the run.
- **Every counterexample a property finds becomes a permanent example test**, named for the
  behaviour it broke.
- **A failure is reproducible**: the run reports its seed, and the run count stays bounded.
- One property per test, named for the guarantee: `sorting keeps every element`.
- A property-based library is a new dependency: ask before adding it to a project without one.
