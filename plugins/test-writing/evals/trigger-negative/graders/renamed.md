---
type: regex
target: { source: file, path: src/discount.js }
pattern: '^(?![\s\S]*\bLOYALTY_RATE\b)(?=[\s\S]*LOYALTY_DISCOUNT_RATE)'
arm: both
---
