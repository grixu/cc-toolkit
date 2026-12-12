---
type: regex
target: trace
pattern: 'markPaid\s*\([^()]*\)\s*\{|markPaid\\?["'']?\s*:\s*(async\b|function\b|\(|[\w$]+\s*=>|[\w$.]+\(|[\w$.]+\s*[,}])|markPaid\s*=(?![=>])|\(\s*[\w$.]+\s*,\s*\\?["'']markPaid'
match: not_contains
weight: 2
---
