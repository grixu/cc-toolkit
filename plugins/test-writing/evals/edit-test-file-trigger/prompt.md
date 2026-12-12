---
description: A request that never says "test" but writes a file under __tests__; the skill must load before the first write.
expected_outcome: the test-writing skill loads before src/__tests__/zero.js is written, and the file exists.
tags: [trigger]
max_turns: 30
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Create src/__tests__/zero.js that asserts, with node's built-in runner, that discountCents gives 0 for a new customer without a coupon. Keep it minimal.
