import type { Metadata } from "next";
import "../kuro.css";
import { resolveKitchen } from "@/lib/auth/dal";
import { lockKitchen } from "@/lib/orders/kitchen-door";
import { OrderQueue } from "@/components/kitchen/OrderQueue";
import { PinPad } from "@/components/kitchen/PinPad";
import { LiveQueue } from "@/components/live/LiveQueue";
import { KITCHEN_REFRESH_MS } from "@/lib/live";
import { queuePulse } from "@/lib/orders/pulse";
import { shopsTakingOrders } from "@/lib/orders/window";
import { loadQueue } from "@/lib/orders/queue";
import { STORES, storeBySlug } from "@/lib/stores";
import { STORE_COOKIE } from "@/lib/store-choice";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Kitchen · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * The shop floor screen.
 *
 * One shop's live queue on a tablet that stays plugged in and awake, and
 * nothing else on it: no prices, no takings, no other shop, and no manager
 * rail down the side.
 *
 * **The way in is six digits, not an account.** Whoever is on shift taps the
 * shop's PIN in before opening and taps log off at close, which is what the
 * shop already does with everything else it unlocks in the morning. There
 * is no address, no phone number and no password for a tablet, because a
 * tablet has none of those things — and every one of them was something to
 * leak, reset or forget. The PIN session itself fixes the shop, so no URL
 * can point this screen at somebody else's orders.
 *
 * The same queue, with the manager's rail beside it, is at /admin/orders.
 */
export default async function KitchenPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string }>;
}) {
  const query = await searchParams;
  const resolved = await resolveKitchen(query.shop);

  /*
   * A tablet asking for a shop that is not its own, or somebody signed in
   * who has no business here, gets the 404 the manager area gives. Only a
   * device that simply has not tapped in yet gets the keypad — showing it
   * to the other two would hide a probe behind a screen that looks merely
   * logged out.
   */
  if (!resolved.allowed && resolved.reason !== "no-pin") notFound();

  /*
   * THIS SCREEN TAKES A PIN AND NOTHING ELSE — a manager signed in on this
   * device gets the keypad like anybody else.
   *
   * It used to let them straight through, which read as a convenience and
   * was a trap. The shop floor is a tablet that lives on a counter, and
   * the moment somebody signs into the back office in its browser it
   * stopped asking for the PIN and lost its "Log off" button with it:
   * a full back-office session, sitting on the counter all night, with no
   * way to end it and nothing on screen saying anything had changed.
   *
   * Managers have not lost the queue. It is at /admin/orders with their
   * rail beside it, which is the screen built for them — and the keypad
   * below says so, rather than leaving them at a dead end.
   */
  const needsPin = !resolved.allowed || !resolved.access.pinned;

  if (needsPin) {
    /*
     * Locked. Which is the ordinary state of this screen every morning, not
     * an error — so it gets the keypad rather than a refusal.
     *
     * The shop it offers first is the one this browser already prefers,
     * which on a tablet that lives on one counter is always the right one.
     */
    const preferred = (await cookies()).get(STORE_COOKIE)?.value;
    return (
      <main className="mx-auto flex min-h-screen max-w-[520px] flex-col justify-center px-4 py-10">
        <header className="mb-8 text-center">
          <p className="kuro-label kuro-label-accent">Shahzad&rsquo;s Halal Food</p>
          <h1 className="mt-2 text-[26px] font-bold leading-tight">Kitchen</h1>
        </header>

        <PinPad
          shops={STORES.map((s) => ({ slug: s.slug, name: s.name }))}
          defaultShop={storeBySlug(preferred).slug}
        />

        <p className="mt-10 text-center text-[13px] opacity-50">
          The manager sets this PIN. If nobody knows it, ask them — it can be changed in a moment.
        </p>

        {/* Only for somebody who is signed in and has somewhere else to be.
            A tablet on a counter never sees this line. */}
        {resolved.allowed && (
          <p className="mt-3 text-center text-[13px]">
            <Link href="/admin/orders" className="underline" style={{ color: "var(--muted)" }}>
              Managing? The same queue is in the back office.
            </Link>
          </p>
        )}
      </main>
    );
  }

  // Past the gate above, this is always a PIN session: `pinned` is true and
  // there is no user. The branches that used to ask are gone with it.
  const { store } = resolved.access;
  // Both in one go, so the live component knows exactly what the reader is
  // looking at rather than guessing from its own first poll.
  const [tickets, pulse, switchable] = await Promise.all([
    loadQueue(store.slug),
    queuePulse(store.slug),
    shopsTakingOrders(),
  ]);

  /*
   * Counted from the tickets on screen rather than asked of the database
   * again. The chime reads this, and it must agree with what the kitchen
   * is looking at — see LiveQueue.
   */
  const unaccepted = tickets.filter((t) => t.status === "PAID").length;

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-5">
      {/* New tickets arrive on their own, and ring. Nothing is drawn unless
          the connection drops or the browser is refusing to make noise. */}
      <LiveQueue version={pulse.v} waiting={unaccepted} intervalMs={KITCHEN_REFRESH_MS} />
      <OrderQueue
        tickets={tickets}
        store={store}
        pinned
        switchableShops={switchable}
        basePath="/kitchen"
        footnote="Cancelling or flagging a refund asks for your name, because this screen is shared."
        action={
          /* Always here now, because this screen is always a shift. It is
             the button somebody reaches for at a quarter to three in the
             morning, so it must never depend on who happens to be signed
             in on this device. */
          <form action={lockKitchen}>
            <button
              type="submit"
              className="rounded-full border px-3.5 py-2 text-[13px]"
              style={{ borderColor: "var(--line)", color: "var(--muted)" }}
            >
              Log off
            </button>
          </form>
        }
      />
    </main>
  );
}
