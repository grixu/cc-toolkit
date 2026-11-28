1. Add `discountedTotal(lines, percent)` to `src/order-service.ts`, returning the total reduced by `percent` per cent.
2. Throw a `RangeError` when `percent` is below 0 or above 30.
3. Leave rounding to the caller: `discountedTotal` returns the unrounded total.
4. Export `MAX_DISCOUNT_PERCENT = 30` from the same module.
