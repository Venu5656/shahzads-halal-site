import { prisma } from "@/lib/db";
import { settleOrderPoints } from "@/lib/loyalty/ledger";

/**
 * An order becomes paid for.
 *
 * Three things reach this moment and they must all do the same work: the
 * Stripe webhook when a card clears, the checkout itself when a reward
 * covered the whole bill, and the development stand-in that exists so the
 * lifecycle can be walked without a Stripe account. Three copies of "set
 * PAID, settle the points, empty the basket" is three places for the points
 * ledger to be forgotten in, and the ledger is the part worth most.
 *
 * **Idempotent by the status guard**, not by a flag: the update matches only
 * a PENDING_PAYMENT row, so a replayed webhook, a double tap or a retry
 * settles nothing twice. The caller is told which way it went.
 *
 * Deliberately not marked `server-only`: the end-to-end suite settles an
 * order through this function rather than reimplementing it, which is the
 * only way those tests exercise the real points arithmetic.
 */
export async function settlePaidOrder(input: {
  orderId: string;
  paymentIntentId?: string | null;
  /** The cookie-keyed basket, for a guest who never signed in before paying. */
  cartKey?: string | null;
}): Promise<{ settled: boolean }> {
  return prisma.$transaction(async (tx) => {
    const moved = await tx.order.updateMany({
      where: { id: input.orderId, status: "PENDING_PAYMENT" },
      data: {
        status: "PAID",
        paidAt: new Date(),
        expiresAt: null,
        ...(input.paymentIntentId
          ? { paymentIntentId: input.paymentIntentId, paymentMethod: "CARD" as const }
          : {}),
      },
    });
    if (moved.count === 0) return { settled: false };

    const order = await tx.order.findUniqueOrThrow({
      where: { id: input.orderId },
      select: {
        id: true,
        userId: true,
        subtotalCents: true,
        discountCents: true,
        pointsSpent: true,
      },
    });
    await settleOrderPoints(tx, order);

    // The basket has done its job. Both keys, because a guest's basket is
    // claimed onto their new account at the moment they pay and either one
    // may still point at it.
    await tx.cartItem.deleteMany({
      where: {
        cart: input.cartKey
          ? { OR: [{ userId: order.userId }, { cartKey: input.cartKey }] }
          : { userId: order.userId },
      },
    });

    return { settled: true };
  });
}
