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

  if (!resolved.allowed) {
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
      </main>
    );
  }

  const { store, user, pinned } = resolved.access;
  // Both in one go, so the live component knows exactly what the reader is
  // looking at rather than guessing from its own first poll.
  const [tickets, pulse, switchable] = await Promise.all([
    loadQueue(store.slug),
    queuePulse(store.slug),
    shopsTakingOrders(),
  ]);

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-5">
      {/* New tickets arrive on their own, and ring. Nothing is drawn unless
          the connection drops or the browser is refusing to make noise. */}
      <LiveQueue version={pulse.v} waiting={pulse.waiting} intervalMs={KITCHEN_REFRESH_MS} />
      <OrderQueue
        tickets={tickets}
        store={store}
        pinned={pinned}
        switchableShops={switchable}
        basePath="/kitchen"
        footnote={
          user
            ? `Signed in as ${user.name}.`
            : "Cancelling or flagging a refund asks for your name, because this screen is shared."
        }
        action={
          // A manager looking at this screen is signed in as themselves and
          // has no shift to end; only the tablet gets a log off.
          pinned ? (
            <form action={lockKitchen}>
              <button
                type="submit"
                className="rounded-full border px-3.5 py-2 text-[13px]"
                style={{ borderColor: "var(--line)", color: "var(--muted)" }}
              >
                Log off
              </button>
            </form>
          ) : null
        }
      />
    </main>
  );
}
