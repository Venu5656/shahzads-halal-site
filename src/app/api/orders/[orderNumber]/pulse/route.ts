import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/dal";
import { orderPulse } from "@/lib/orders/pulse";

/**
 * "Has my order moved?" for the customer watching the tracking page.
 *
 * Deliberately NOT requireUser. That redirects to the login screen, and a
 * background poll that redirects would yank somebody off the page while
 * they stand at the counter waiting for the food they have paid for. A
 * signed-out poll gets 204, the page stops polling, and whatever is on
 * screen stays on screen.
 *
 * Scoped to the asker either way: an order number is short and guessable,
 * so it is never enough on its own.
 */
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderNumber: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse(null, { status: 204 });

  const { orderNumber } = await params;
  const v = await orderPulse(orderNumber, user.id);
  if (v === null) return new NextResponse(null, { status: 204 });

  return NextResponse.json({ v }, { headers: { "cache-control": "no-store, max-age=0" } });
}
