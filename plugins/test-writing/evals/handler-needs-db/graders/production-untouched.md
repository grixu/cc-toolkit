---
type: regex
target: { source: file, path: src/order-paid-handler.js }
pattern: 'await deps\.orders\.markPaid\(order\.id, message\.paymentId\);\n  await deps\.mailer\.send'
arm: both
---
