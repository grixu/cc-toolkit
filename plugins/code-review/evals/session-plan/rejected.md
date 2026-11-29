User: Add a discount to order totals in src/order-service.ts.

Assistant: Here is a plan.

## Plan: order discounts

1. Add `discountedTotal(lines, percent)` to `src/order-service.ts`.
2. Reject a `percent` above 50 with a `RangeError`.
3. Round the result to two decimals.

User: No, scrap that plan. Just write the function, I'll steer as we go.

Assistant: Added discountedTotal to src/order-service.ts.

User: Also export the cap as MAX_DISCOUNT_PERCENT, 30. Commit it on feat/order-discount.

Assistant: Done and committed.
