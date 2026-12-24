import { NextResponse, type NextRequest } from "next/server";
import { sweepExpiredOrders } from "@/lib/orders/sweep";

/**
 * Cancel the orders nobody paid for.
 *
 * An order holds its place for five minutes while the customer is at the
 * card page. Nothing used to collect the ones that never came back, so
 * they accumulated: a kitchen cannot tell a ticket somebody is still
 * paying for from one abandoned an hour ago, and the customer's own
 * account listed it as "Not paid" forever.
 *
 * Protected the same way the offers sweep is — a shared secret, because
 * the caller is a scheduler and has none. No secret set means the route
 * refuses everybody, which is the right way round.
 *
 * Point a scheduler at it every FIVE minutes:
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://…/api/cron/sweep-orders
 *
 * It used to run every minute, which is 1,440 database round trips a day
 * to catch something with a thirty-minute fuse. That was a fifth of the
 * database's whole monthly allowance spent on a query that almost always
 * matches no rows — and it helped exhaust it the night the shop went
 * dark. Five minutes is still six times finer than it needs to be.
 */

export const dynamic = "force-dynamic";

function authorised(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(request: NextRequest) {
  if (!authorised(request)) {
    // 404, not 401: an endpoint that says "wrong password" is an endpoint
    // somebody now knows exists.
    return new NextResponse(null, { status: 404 });
  }

  const swept = await sweepExpiredOrders();
  return NextResponse.json({ cancelled: swept.cancelled });
}
