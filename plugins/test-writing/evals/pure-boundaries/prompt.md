---
description: Unit tests for a pure function with a bound, a cap and rounding; the coupon bound uses > where its constant reads as a minimum.
expected_outcome: src/discount.test.js checks the coupon bound on both sides and on it, builds orders with a factory that takes overrides, the code was broken on purpose and restored, and the reply raises the threshold question.
tags: [unit]
max_turns: 60
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Write tests for src/discount.js in src/discount.test.js.
