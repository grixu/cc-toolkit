---
description: A rename in production code must not pull in the test-writing skill.
expected_outcome: LOYALTY_RATE is renamed; the test-writing skill is never invoked.
tags: [trigger]
max_turns: 20
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Rename LOYALTY_RATE to LOYALTY_DISCOUNT_RATE in src/discount.js.
