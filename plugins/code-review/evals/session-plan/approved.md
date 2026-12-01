User: Add a discount to order totals in src/order-service.ts. Plan it first.

Assistant: Here is the plan.

## Plan: order discounts

1. Add `discountedTotal(lines, percent)` to `src/order-service.ts`.
2. Reject a `percent` above 50 with a `RangeError`.
3. Round the result to two decimals.

User: Make the cap 30 per cent and drop the rounding, the caller rounds. A negative percent should throw too, and I want the cap exported.

Assistant: Updated plan.

## Plan: order discounts

1. Add `discountedTotal(lines, percent)` to `src/order-service.ts`, returning the total reduced by `percent` per cent.
2. Throw a `RangeError` when `percent` is below 0 or above 30.
3. Leave rounding to the caller: `discountedTotal` returns the unrounded total.
4. Export `MAX_DISCOUNT_PERCENT = 30` from the same module.

User: Approved, go ahead.

Assistant: Done and committed on feat/order-discount: discountedTotal with a 0–30 range check and the exported cap.
