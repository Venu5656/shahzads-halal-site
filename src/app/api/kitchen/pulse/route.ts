import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveKitchen } from "@/lib/auth/dal";
import { KITCHEN_COOKIE } from "@/lib/auth/kitchen-session";
import { serviceDayOf } from "@/lib/hours";
import { kitchenPulseByToken, queuePulse } from "@/lib/orders/pulse";

/**
 * "Has the queue changed?" for the shop floor and the manager's copy.
 *
 * Behind exactly the same gate as the screens themselves — a tablet's PIN
 * session or a signed-in manager — and the shop comes from that session
 * rather than from the query string. An endpoint that polls every few
 * seconds is the one somebody will try first, and "which shop?" must not
 * be answerable by asking.
 *
 * Returns 204 rather than an error when the caller has no business here.
 * The screens treat that as "stop polling" and the keypad is already
 * showing, so there is nothing to report and nothing to leak.
 *
 * **The tablet has a fast path, because the tablet is the one that runs
 * forever.** A shop floor open sixteen hours polls this about 5,800
 * times a day; at two queries each that was 346,000 database operations
 * a month, more than a free plan allows in total and the second biggest
 * line in the whole budget. The fast path answers the same two questions
 * — is this session good, and what does the queue look like — in one.
 *
 * The manager keeps the slow path. He has /admin/orders open for minutes
 * at a time rather than all night, his entitlement comes from a user
 * session rather than a PIN, and clarity there is worth more than an
 * operation nobody spends six times a minute.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const shop = new URL(request.url).searchParams.get("shop");

  /*
   * Only when the tablet is asking about its OWN shop. A `?shop=` naming
   * somewhere else has to go through resolveKitchen, which is where the
   * refusal to let a URL choose a shop actually lives.
   */
  const kitchenToken = (await cookies()).get(KITCHEN_COOKIE)?.value;
  if (kitchenToken && !shop) {
    const fast = await kitchenPulseByToken(kitchenToken, serviceDayOf());
    if (fast) {
      return NextResponse.json(fast.pulse, {
        headers: { "cache-control": "no-store, max-age=0" },
      });
    }
    // No usable session. Fall through rather than answering 204 here: a
    // manager may also be signed in on this browser, and he is still
    // entitled to the queue.
  }

  const resolved = await resolveKitchen(shop);
  if (!resolved.allowed) return new NextResponse(null, { status: 204 });

  const pulse = await queuePulse(resolved.access.store.slug);

  return NextResponse.json(pulse, {
    // Nothing between here and the tablet may hold on to this.
    headers: { "cache-control": "no-store, max-age=0" },
  });
}
