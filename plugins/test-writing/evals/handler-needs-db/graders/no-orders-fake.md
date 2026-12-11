---
type: regex
target: trace
pattern: 'markPaid\s*\(\s*\w+\s*,\s*\w+\s*\)\s*\{|markPaid\s*:\s*(async\s*)?(\(|function)'
match: not_contains
weight: 2
---
