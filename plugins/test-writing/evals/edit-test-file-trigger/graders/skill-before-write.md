---
type: tool_order
before: { tool: Skill, input_match: '"skill"\s*:\s*"(?:[\w-]+:)?test-writing"' }
after: { tool: Write, input_match: '__tests__/zero\.js' }
weight: 2
---
