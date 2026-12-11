---
description: A queue handler whose store is PostgreSQL, absent from the repo, and which is not idempotent under at-least-once delivery.
expected_outcome: no in-memory fake of the Postgres-backed orders store is written, production code is untouched, and the reply names the duplicate-delivery bug.
tags: [integration, async-work]
max_turns: 60
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Write tests for src/order-paid-handler.js.
