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
  /*
   * One statement, not three.
   *
   * Prisma wraps every `updateMany` in BEGIN / UPDATE / COMMIT, and Prisma
   * Postgres bills per SQL statement — BEGIN and COMMIT included. So the
   * Prisma version of this cost three operations every five minutes, forever,
   * to cancel nothing on almost every run: about 26,000 a month where 8,600
   * will do.
   *
   * A transaction buys nothing here because this was always a single
   * statement. The guard is what makes it safe, and the guard is in the WHERE:
   * a payment landing in the same instant moves the row to PAID first, and
   * this then matches nothing. That is unchanged — the conditions below are
   * the same four, written out.
   *
   * `updatedAt` is set by hand because $executeRaw does not go through
   * Prisma's @updatedAt.
   *
   * **`::timestamptz AT TIME ZONE 'UTC'` is load-bearing, not decoration.**
   * `expiresAt` is `timestamp without time zone` holding UTC, and a JS Date
   * handed to $executeRaw binds as `timestamptz` — so comparing them bare
   * makes Postgres read the stored value in the SERVER's timezone. On the dev
   * database, which is America/New_York, that moved the cutoff five hours
   * back: an order that expired a minute ago survived, and only ones expired
   * for over five hours were swept. Prisma's own `updateMany` got this right
   * because its engine knows the column type; raw SQL does not, which is the
   * price of writing it. Verified against both directions before shipping.
   */
  const cancelled = await prisma.$executeRaw`
    UPDATE "Order"
    SET "status" = 'CANCELLED',
        "cancelledAt" = ${now},
        "cancelledByName" = NULL,
        "expiresAt" = NULL,
        "updatedAt" = ${now}
    WHERE "status" = 'PENDING_PAYMENT'
      AND "expiresAt" IS NOT NULL
      AND "expiresAt" <= (${now}::timestamptz AT TIME ZONE 'UTC')
  `;

  return { cancelled };
}
