import "server-only";
import type { LoyaltyEventKind, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { pointsForSpend, reverseForRefund } from "./rules";

/**
 * Writing to the points ledger.
 *
 * Two invariants, and every function here exists to hold them:
 *
 *  1. **The ledger is the truth.** `User.pointsBalance` is a cache. It is only
 *     ever moved in the same transaction as the event that explains the move,
 *     so it cannot drift without the ledger drifting too.
 *  2. **Nothing is updated or deleted.** A mistake is corrected by appending
 *     its opposite. That is what keeps "why does this customer have ninety
 *     points" answerable a year later.
 *
 * Balance changes go through `prisma.user.update` with an `increment`, never a
 * read-then-write: two orders settling at once would otherwise each read the
 * old balance and one of the two increments would vanish.
 */

type Tx = Prisma.TransactionClient;

/** Append one event and move the cached balance with it, atomically. */
async function append(
  tx: Tx,
  input: {
    userId: string;
    kind: LoyaltyEventKind;
    /** Signed: positive adds, negative removes. */
    points: number;
    orderId?: string | null;
    reason?: string | null;
  },
): Promise<number> {
  // The increment and the read-back are one statement, so balanceAfter is the
  // real post-write balance even under concurrency — not a guess made before.
  const user = await tx.user.update({
    where: { id: input.userId },
    data: { pointsBalance: { increment: input.points } },
    select: { pointsBalance: true },
  });

  await tx.loyaltyEvent.create({
    data: {
      userId: input.userId,
      kind: input.kind,
      points: input.points,
      orderId: input.orderId ?? null,
      balanceAfter: user.pointsBalance,
      reason: input.reason ?? null,
    },
  });

  return user.pointsBalance;
}

/**
 * Settle an order that has just been paid for: spend what it redeemed, earn
 * what it earned.
 *
 * Called from inside the transaction that marks the order paid, so a customer
 * can never be charged without the points moving, or have points move for an
 * order that never completed.
 *
 * `pointsSpent` is recorded as a negative event. It was already decided at
 * checkout by `redeem()`; this function does not re-derive it, because the
 * balance may have changed since the quote was shown and re-deriving it here
 * would silently charge a different number of points than the customer agreed.
 */
export async function settleOrderPoints(
  tx: Tx,
  order: { id: string; userId: string; subtotalCents: number; discountCents: number; pointsSpent: number },
): Promise<{ pointsEarned: number; balanceAfter: number }> {
  let balance = 0;

  if (order.pointsSpent > 0) {
    balance = await append(tx, {
      userId: order.userId,
      kind: "SPEND",
      points: -order.pointsSpent,
      orderId: order.id,
      reason: "Reward applied at checkout",
    });
  }

  // Earned on the pre-tax subtotal AFTER the discount: you earn on what you
  // actually spent.
  const pointsEarned = pointsForSpend(order.subtotalCents - order.discountCents);

  if (pointsEarned > 0) {
    balance = await append(tx, {
      userId: order.userId,
      kind: "EARN",
      points: pointsEarned,
      orderId: order.id,
      reason: null,
    });
  }

  if (pointsEarned > 0 || order.pointsSpent > 0) {
    await tx.order.update({
      where: { id: order.id },
      data: { pointsEarned },
    });
  }

  return { pointsEarned, balanceAfter: balance };
}

/**
 * Reverse an order's points because it was refunded.
 *
 * **Two movements, not one.** Points the order earned come off, because the
 * money was returned; points it spent go back, because the food never arrived.
 * Leaving the second one out is the bug that takes a saved-up reward away from
 * a customer on an order the shop itself cancelled — see the worked example in
 * docs/LOYALTY-RULES.md.
 *
 * Idempotent: an order whose points have already been reversed is left alone,
 * so a retried webhook or a double-clicked refund button cannot pay the
 * restore twice.
 */
export async function reverseOrderPoints(
  tx: Tx,
  orderId: string,
  reason: string,
): Promise<{ clawback: number; restore: number; balanceAfter: number } | null> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      userId: true,
      pointsEarned: true,
      pointsSpent: true,
      user: { select: { pointsBalance: true } },
    },
  });
  if (!order) return null;

  const alreadyReversed = await tx.loyaltyEvent.findFirst({
    where: { orderId, kind: { in: ["CLAWBACK", "RESTORE"] } },
    select: { id: true },
  });
  if (alreadyReversed) return null;

  const plan = reverseForRefund({
    balance: order.user.pointsBalance,
    pointsEarned: order.pointsEarned,
    pointsSpent: order.pointsSpent,
  });

  let balance = order.user.pointsBalance;

  if (plan.clawback > 0) {
    balance = await append(tx, {
      userId: order.userId,
      kind: "CLAWBACK",
      points: -plan.clawback,
      orderId,
      reason,
    });
  }

  if (plan.restore > 0) {
    balance = await append(tx, {
      userId: order.userId,
      kind: "RESTORE",
      points: plan.restore,
      orderId,
      reason,
    });
  }

  return { clawback: plan.clawback, restore: plan.restore, balanceAfter: balance };
}

/** A manual correction by the owner. Always needs a reason. */
export async function adjustPoints(input: {
  userId: string;
  points: number;
  reason: string;
}): Promise<number> {
  if (!input.reason.trim()) throw new Error("An adjustment must say why.");
  return prisma.$transaction((tx) =>
    append(tx, { userId: input.userId, kind: "ADJUST", points: input.points, reason: input.reason }),
  );
}

/**
 * Recompute a balance from the ledger and report whether the cache was right.
 *
 * The cache exists so a page render does not sum the ledger; this is how we
 * find out if it has drifted, rather than assuming it has not. Safe to run
 * against a live account — it repairs rather than reporting only.
 */
export async function reconcileBalance(
  userId: string,
): Promise<{ cached: number; actual: number; repaired: boolean }> {
  const [user, sum] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { pointsBalance: true } }),
    prisma.loyaltyEvent.aggregate({ where: { userId }, _sum: { points: true } }),
  ]);

  const actual = sum._sum.points ?? 0;
  if (actual === user.pointsBalance) {
    return { cached: user.pointsBalance, actual, repaired: false };
  }

  await prisma.user.update({ where: { id: userId }, data: { pointsBalance: actual } });
  return { cached: user.pointsBalance, actual, repaired: true };
}
