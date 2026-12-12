# test-writing

Makes Claude plan, write and refactor automated tests by one set of rules, in any language and test runner. Each behavior gets the fastest test that proves it, your app's database is never mocked, and each test is shown to fail when the code it guards is broken.

## What you get

- **The `test-writing` skill.** The core rules cover which level to test at, test doubles, names, data, assertions, and what to do when a test goes red. Each file below adds its own rules, and the five test-type files also list the cases to cover:

  | File | Covers |
  |---|---|
  | `unit.md` | Pure functions and domain logic, with property-based tests |
  | `integration.md` | An entry point on the real database, outside systems faked at the edge |
  | `async-work.md` | Queue consumers, background jobs, scheduled tasks, webhooks |
  | `contract.md` | Keeping a fake of an external API honest against the real one |
  | `e2e.md` | Journeys through a real browser |
  | `scenarios.md` | Business rules as examples, Example Mapping, `.feature` files |
  | `refactor.md` | Moving tests to the fastest level that proves them, and removing duplicates |

- **A reminder.** When a prompt is about tests, Claude is told to load the skill. The first edit of a test file in a session or subagent is refused until the skill is loaded; the retry goes through, so nothing stays blocked.

Claude also loads the skill on its own when the task is about tests. Type `/test-writing:test-writing` to load it yourself.

## Requirements

- **Claude Code with mods turned on**, for the reminder. Tested on Claude Code 2.1.345. On Team and Enterprise plans, install it as an organization mod, or an admin setting such as `allowManagedModsOnly` may turn the mod off. The skill works without the mod.

## Install

```
/plugin install test-writing@cc-toolkit
```

## Evals

```
claude plugin eval plugins/test-writing --scaffold --trust-plugin --allow-tools Bash Write Edit
```

Four cases in `evals/`, each also run without the plugin to show what it adds: boundary cases and proof by breaking the code for a pure function, a queue handler whose store is a database the repo does not contain, loading the skill before writing a test file, and a production-code rename that must not load it.

## Credits

Parts of the skill are adapted from [marekkirejczyk/skills](https://github.com/marekkirejczyk/skills/tree/main/skills/refactor-tests) (MIT); see `NOTICE.md`.
