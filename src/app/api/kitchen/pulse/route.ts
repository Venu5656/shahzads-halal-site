import { NextResponse } from "next/server";
import { resolveKitchen } from "@/lib/auth/dal";
import { queuePulse } from "@/lib/orders/pulse";

/**
 * "Has the queue changed?" for the shop floor and the manager's copy.
 *
 * Behind exactly the same gate as the screens themselves — resolveKitchen,
 * which means a tablet's PIN session or a signed-in manager, and the shop
 * comes from that session rather than from the query string. An endpoint
 * that polls every few seconds is the one somebody will try first, and
 * "which shop?" must not be answerable by asking.
 *
 * Returns 204 rather than an error when the caller has no business here.
 * The screens treat that as "stop polling" and the keypad is already
 * showing, so there is nothing to report and nothing to leak.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const shop = new URL(request.url).searchParams.get("shop");
  const resolved = await resolveKitchen(shop);
  if (!resolved.allowed) return new NextResponse(null, { status: 204 });

  const pulse = await queuePulse(resolved.access.store.slug);

  return NextResponse.json(pulse, {
    // Nothing between here and the tablet may hold on to this.
    headers: { "cache-control": "no-store, max-age=0" },
  });
}
