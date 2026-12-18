import { prisma } from "@/lib/db";

/**
 * Orders whose payment window ran out.
 *
 * Cancelled rather than deleted. The row is the only record that somebody
 * tried: it carries the basket they built, the name they typed and the
 * time they gave up, and that is worth having when the owner asks why a
 * Friday looked quiet. Deleting it would also take the order number out of
 * sequence, which makes two orders an hour apart look consecutive.
 *
 * **Nothing to refund and no points to reverse.** These never reached PAID,
 * so no money moved and `settleOrderPoints` never ran — the status guard
 * below is what guarantees that: a payment that lands in the same second
 * as the sweep moves the row to PAID first and this update then matches
 * nothing.
 */
export async function sweepExpiredOrders(now: Date = new Date()): Promise<{ cancelled: number }> {
  const result = await prisma.order.updateMany({
    where: {
      status: "PENDING_PAYMENT",
      expiresAt: { not: null, lte: now },
    },
    data: {
      status: "CANCELLED",
      cancelledAt: now,
      cancelledByName: null,
      expiresAt: null,
    },
  });

  return { cancelled: result.count };
}
