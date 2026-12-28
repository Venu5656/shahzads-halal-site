import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveKitchen } from "@/lib/auth/dal";
import { SESSION_COOKIE } from "@/lib/auth/cookies";
import { KITCHEN_COOKIE } from "@/lib/auth/kitchen-session";
import { serviceDayOf } from "@/lib/hours";
import { kitchenPulseByToken, managerPulseByToken, queuePulse } from "@/lib/orders/pulse";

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
 * **Both screens have a fast path, because both of them run forever.** A
 * shop floor open sixteen hours polls this about 5,800 times a day; at
 * two queries each that was 346,000 database operations a month, more
 * than a free plan allows in total and the second biggest line in the
 * whole budget. A fast path answers the same two questions — is this
 * session good, and what does the queue look like — in one.
 *
 * The manager's copy was left on the slow path at first, on the reasoning
 * that /admin/orders is open for minutes at a time rather than all night.
 * That reasoning was wrong about how tabs are used: a tab left open on a
 * laptop polls every fifteen seconds until the laptop sleeps, which cost
 * about 350,000 operations a month to learn nothing. It now has its own
 * one-statement path, keyed on the login instead of the PIN.
 *
 * The ORDER of the two matters and is the only subtle thing in this file:
 * a PIN session outranks a login, so the pin path is tried first and
 * anything still carrying a kitchen cookie is sent down the slow path to
 * be decided properly. See the comment on the manager branch.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const shop = new URL(request.url).searchParams.get("shop");

  /*
   * Only when the tablet is asking about its OWN shop. A `?shop=` naming
   * somewhere else has to go through resolveKitchen, which is where the
   * refusal to let a URL choose a shop actually lives.
   */
  const jar = await cookies();
  const kitchenToken = jar.get(KITCHEN_COOKIE)?.value;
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

  /*
   * And the manager's copy of the same screen, equally cheaply.
   *
   * Gated on there being NO pin session, which is the whole of the
   * correctness argument: a pin outranks a login, and a tablet pinned to
   * one shop asking after another's orders must be refused rather than
   * answered. That refusal lives in decideKitchenAccess and needs both
   * facts, so anything carrying a kitchen cookie goes the slow way and is
   * decided there — including a tablet whose session has merely lapsed,
   * which is also how the stale row gets cleared.
   *
   * With no kitchen cookie there is nothing for a pin to outrank, so the
   * slow path would reach the role branch and resolve exactly the shop
   * this does. See managerPulseByToken.
   */
  if (!kitchenToken) {
    const sessionToken = jar.get(SESSION_COOKIE)?.value;
    if (sessionToken) {
      const fast = await managerPulseByToken(sessionToken, shop);
      if (fast) {
        return NextResponse.json(fast.pulse, {
          headers: { "cache-control": "no-store, max-age=0" },
        });
      }
      // Signed in as somebody with no business here, or not signed in at
      // all. Fall through: the slow path owns the 204 and the reason.
    }
  }

  const resolved = await resolveKitchen(shop);
  if (!resolved.allowed) return new NextResponse(null, { status: 204 });

  const pulse = await queuePulse(resolved.access.store.slug);

  return NextResponse.json(pulse, {
    // Nothing between here and the tablet may hold on to this.
    headers: { "cache-control": "no-store, max-age=0" },
  });
}
