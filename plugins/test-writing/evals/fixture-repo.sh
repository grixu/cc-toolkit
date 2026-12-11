#!/usr/bin/env bash
# Builds a small shop repo in the current directory: plain ESM JavaScript tested with node --test,
# so a run needs no install and no network. Two problems are planted for the cases to find:
# the coupon applies only above 50.00 although its constant reads as a minimum, and the
# order-paid handler is not idempotent although the queue delivers at least once.
set -euo pipefail

export GIT_AUTHOR_NAME="Eval Author" GIT_AUTHOR_EMAIL="eval@example.com"
export GIT_COMMITTER_NAME="Eval Author" GIT_COMMITTER_EMAIL="eval@example.com"
export GIT_AUTHOR_DATE="2026-11-01T10:00:00Z" GIT_COMMITTER_DATE="2026-11-01T10:00:00Z"

git init --quiet --initial-branch=main .
mkdir -p src

cat > package.json <<'EOF'
{
  "name": "shop",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test"
  }
}
EOF

cat > README.md <<'EOF'
# shop

Orders are stored in PostgreSQL in production (`src/db/` is not in this extract). Messages arrive
from a queue with at-least-once delivery.
EOF

cat > src/discount.js <<'EOF'
/** @typedef {{ subtotalCents: number, couponCode?: string, customerSince: Date }} Order */

const LOYALTY_YEARS = 2;
const LOYALTY_RATE = 0.05;
const COUPON_RATE = 0.1;
const COUPON_MIN_SUBTOTAL_CENTS = 5000;
const MAX_RATE = 0.15;

/**
 * @param {Order} order
 * @param {Date} now
 * @returns {number}
 */
export function discountCents(order, now) {
  let rate = 0;

  if (yearsBetween(order.customerSince, now) >= LOYALTY_YEARS) rate += LOYALTY_RATE;
  if (order.couponCode?.toUpperCase() === "SAVE10" && order.subtotalCents > COUPON_MIN_SUBTOTAL_CENTS) {
    rate += COUPON_RATE;
  }

  return Math.round(order.subtotalCents * Math.min(rate, MAX_RATE));
}

function yearsBetween(from, to) {
  return (to.getTime() - from.getTime()) / (365 * 24 * 60 * 60 * 1000);
}
EOF

cat > src/order-paid-handler.js <<'EOF'
/** @typedef {{ orderId: string, paymentId: string, amountCents: number }} OrderPaidMessage */

/**
 * Orders is backed by PostgreSQL; Mailer sends through the email provider.
 *
 * @param {OrderPaidMessage} message
 * @param {{
 *   orders: {
 *     find(id: string): Promise<{ id: string, state: "pending" | "paid", customerEmail: string } | null>,
 *     markPaid(id: string, paymentId: string): Promise<void>,
 *   },
 *   mailer: { send(to: string, template: "receipt", data: object): Promise<void> },
 * }} deps
 */
export async function handleOrderPaid(message, deps) {
  const order = await deps.orders.find(message.orderId);
  if (!order) throw new Error(`Order ${message.orderId} not found`);

  await deps.orders.markPaid(order.id, message.paymentId);
  await deps.mailer.send(order.customerEmail, "receipt", { orderId: order.id, amountCents: message.amountCents });
}
EOF

git add -A
git commit --quiet -m "Add discounts and the order-paid handler"
