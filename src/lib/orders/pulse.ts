import "server-only";
import { prisma } from "@/lib/db";
import type { StoreSlug } from "@/lib/stores";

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
