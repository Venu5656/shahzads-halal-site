import "server-only";
import { prisma } from "@/lib/db";
import { DEFAULT_STORE, isStoreSlug, type StoreSlug } from "@/lib/stores";
import { sha256 } from "@/lib/auth/crypto";

/**
 * "Has anything changed?", answered as cheaply as the database can.
 *
 * The screens poll this rather than the queue itself. Re-rendering a page
 * every few seconds to discover that nothing happened is most of the cost
 * and all of the risk: it is the thing that makes a screen flicker under
 * somebody's hands. So the poll fetches a few bytes, and the page is only
 * re-rendered on the rare tick where those bytes differ.
 *
 * The token is a count and the newest timestamp. Between them they catch
 * every change that matters:
 *
 *   * a new order arrives            → count goes up
 *   * one is accepted or marked ready → updatedAt moves
 *   * one is collected or cancelled   → count goes down
 *
 * Both come from one aggregate over an index that already exists
 * (storeSlug, status, createdAt), so this is far cheaper than loadQueue —
 * no rows, no items, no joins.
 */

/** The statuses the kitchen is working on, matching loadQueue exactly. */
const LIVE = ["PAID", "CONFIRMED", "PREPARING", "READY"] as const;

export type QueuePulse = {
  /** Changes whenever the queue does. Compared as an opaque string. */
  v: string;
};

export async function queuePulse(storeSlug: StoreSlug): Promise<QueuePulse> {
  /*
   * One aggregate, and nothing else.
   *
   * This used to count unaccepted orders too, to drive the chime. It does
   * not any more: how many are waiting is visible in the tickets the page
   * has already rendered, so counting them again here was a second query
   * every ten seconds per tablet, forever, to learn something the screen
   * already knew.
   */
  const all = await prisma.order.aggregate({
    where: { storeSlug, status: { in: [...LIVE] } },
    _count: { _all: true },
    _max: { updatedAt: true },
  });

  return { v: `${all._count._all}:${all._max.updatedAt?.getTime() ?? 0}` };
}

/**
 * The token for one order, built in ONE place.
 *
 * Status and the stamp together, because a retried transition can move the
 * stamp without moving the status and the page should still re-read — the
 * ready-email claim lives on the same row.
 *
 * The page seeds the live component with this and the endpoint answers
 * with it. If the two ever spelled it differently the first poll would
 * always look like a change — or, far worse, never would.
 */
export function orderVersion(status: string, updatedAt: Date): string {
  return `${status}:${updatedAt.getTime()}`;
}

export async function orderPulse(orderNumber: string, userId: string): Promise<string | null> {
  const order = await prisma.order.findFirst({
    where: { orderNumber, userId },
    select: { status: true, updatedAt: true },
  });
  if (!order) return null;
  return orderVersion(order.status, order.updatedAt);
}

/**
 * A tablet's whole pulse — the entitlement check AND the queue — in ONE
 * database operation.
 *
 * The slow version was two: look up the PIN session row, then aggregate
 * the shop's live orders. Two every ten seconds, per tablet, for as long
 * as a shop is open, is about 346,000 database operations a month — more
 * than the free plan allows in total, and the second largest line in the
 * whole budget after the printer.
 *
 * It is the same two questions in the same order, as one statement:
 * `session` finds the PIN session, rejecting a token from a previous
 * trading day or a lapsed expiry exactly as the Prisma version does, and
 * the aggregate is scoped to whatever shop that row names — so the shop
 * still comes from the session, never from the URL.
 *
 * What it deliberately does NOT do is delete a stale session row. The
 * slow path does that for tidiness, and tidiness is not worth a write on
 * a path that runs six times a minute: the row is harmless, it is already
 * refused here, and the next real page load clears it.
 *
 * Returns null when there is no usable session, which the caller turns
 * into the same 204 the slow path produces — the signal that tells a
 * tablet to stop polling for the night.
 *
 * **`now() AT TIME ZONE 'UTC'`, not `now()`.** Prisma maps DateTime to
 * `timestamp without time zone` and writes UTC into it, but `now()` is a
 * `timestamptz` — so comparing the two makes Postgres read the stored
 * value in the SERVER's timezone. On a server set to America/New_York
 * that reads every stored expiry as five hours later than it is, and an
 * expired session goes on being accepted for the rest of the evening.
 * Converting now() to a naive UTC timestamp compares like with like and
 * stops the answer depending on a database setting nobody here controls.
 */
export async function kitchenPulseByToken(
  token: string,
  serviceDay: string,
): Promise<{ storeSlug: string; pulse: QueuePulse } | null> {
  if (!token || token.length > 128) return null;

  const rows = await prisma.$queryRaw<
    { storeSlug: string; orders: bigint; latest: Date | null }[]
  >`
    WITH session AS (
      SELECT "storeSlug"
      FROM "KitchenSession"
      WHERE "id" = ${sha256(token)}
        AND "serviceDay" = ${serviceDay}
        AND "expiresAt" > (now() AT TIME ZONE 'UTC')
    )
    SELECT
      session."storeSlug",
      count(o.*) AS orders,
      max(o."updatedAt") AS latest
    FROM session
    LEFT JOIN "Order" o
      ON o."storeSlug" = session."storeSlug"
     AND o."status" IN ('PAID', 'CONFIRMED', 'PREPARING', 'READY')
    GROUP BY session."storeSlug"
  `;

  const row = rows[0];
  if (!row || !isStoreSlug(row.storeSlug)) return null;

  return {
    storeSlug: row.storeSlug,
    pulse: { v: `${Number(row.orders)}:${row.latest?.getTime() ?? 0}` },
  };
}

/**
 * The manager's whole pulse — the login, the role AND the queue — in ONE
 * database operation.
 *
 * The tablet got this treatment and the manager's copy of the same screen
 * did not, for a reason that turned out to be an accident rather than a
 * decision. The fast path above is gated on there being no `?shop=`, and
 * `/admin/orders` always sends one — so every manager poll fell through to
 * the slow path and paid two operations to answer the question the tablet
 * answers in one: `getCurrentUser` to resolve the session, then
 * `queuePulse` to aggregate.
 *
 * Two every fifteen seconds for as long as a tab is left open is about
 * 350,000 operations a month, and a manager's tab is left open the way
 * tabs are. Halving it is the single cheapest thing left in the budget.
 *
 * Everything the slow path checked is still checked, in the same order:
 *
 *   * the session row must exist and not have expired;
 *   * `disabledAt` must be null — the break-glass in validateSessionToken
 *     that ends every session an account holds on its next request, which
 *     a fast path quietly skipping would turn into a fast path that
 *     outlives a revoked login;
 *   * the role must be MANAGER or OWNER. A CUSTOMER, or a STAFF row left
 *     over from the old model, gets no rows and the caller answers 204.
 *
 * What it deliberately does NOT do is slide the session's expiry forward.
 * The slow path does, and on a path that runs four times a minute that is
 * a write to move a date thirty days into the future. Any real page load
 * still slides it, so a manager would have to watch an unchanging queue
 * for fifteen days without a single navigation to notice.
 *
 * Which shop is decided in TypeScript rather than in the SQL, because for
 * a back-office role choosing a shop is navigation and not a permission
 * decision — an unrecognised slug falls back to the default exactly as
 * decideKitchenAccess does, rather than refusing.
 *
 * **It is only safe to call when there is no PIN session on the request.**
 * A PIN outranks a login, and a `?shop=` that disagrees with the PIN's own
 * shop has to be refused as `wrong-shop`; that is decideKitchenAccess's
 * job, and this function cannot see the PIN to do it. The route handler
 * enforces that ordering.
 */
export async function managerPulseByToken(
  token: string,
  requestedSlug: string | null | undefined,
): Promise<{ storeSlug: StoreSlug; pulse: QueuePulse } | null> {
  if (!token || token.length > 128) return null;

  const storeSlug: StoreSlug =
    requestedSlug && isStoreSlug(requestedSlug) ? requestedSlug : DEFAULT_STORE;

  const rows = await prisma.$queryRaw<{ orders: bigint; latest: Date | null }[]>`
    WITH manager AS (
      SELECT 1 AS ok
      FROM "Session" s
      JOIN "User" u ON u."id" = s."userId"
      WHERE s."id" = ${sha256(token)}
        AND s."expiresAt" > (now() AT TIME ZONE 'UTC')
        AND u."disabledAt" IS NULL
        AND u."role" IN ('MANAGER', 'OWNER')
    )
    SELECT
      count(o.*) AS orders,
      max(o."updatedAt") AS latest
    FROM manager
    LEFT JOIN "Order" o
      ON o."storeSlug" = ${storeSlug}
     AND o."status" IN ('PAID', 'CONFIRMED', 'PREPARING', 'READY')
    GROUP BY manager.ok
  `;

  const row = rows[0];
  if (!row) return null;

  return {
    storeSlug,
    // Spelled exactly as queuePulse spells it. If these two ever disagreed,
    // a manager switching between the fast and slow path mid-session would
    // see one phantom refresh — or, far worse, stop seeing real ones.
    pulse: { v: `${Number(row.orders)}:${row.latest?.getTime() ?? 0}` },
  };
}
