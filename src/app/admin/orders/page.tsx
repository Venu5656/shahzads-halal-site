import type { Metadata } from "next";
import { BACK_OFFICE_ROLES, requireKitchen, requireRole } from "@/lib/auth/dal";
import { prisma } from "@/lib/db";
import { PauseSwitch, type ShopPause } from "@/components/admin/PauseSwitch";
import { STORES } from "@/lib/stores";
import { OrderQueue } from "@/components/kitchen/OrderQueue";
import { LiveQueue } from "@/components/live/LiveQueue";
import { MANAGER_REFRESH_MS } from "@/lib/live";
import { queuePulse } from "@/lib/orders/pulse";
import { shopsTakingOrders } from "@/lib/orders/window";
import { loadQueue } from "@/lib/orders/queue";

export const metadata: Metadata = {
  title: "Orders · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * The live queue, with the manager's rail still beside it.
 *
 * This used to be a link straight out to /kitchen, which is the shop floor
 * screen and has no rail on purpose. The effect was that opening Orders
 * closed the back office: every other link went with it, and the way back
 * was the browser's back button. A manager checking on the night should be
 * able to look at the tickets and then at the refunds without leaving.
 *
 * `requireKitchen` is reused rather than reimplemented, so the shop a
 * manager is allowed to see is decided in exactly one place.
 *
 * It is NOT the gate on this page, though, and the requireRole below is.
 * requireKitchen now admits a tablet that has tapped a shop PIN in, because
 * that is the shop floor's whole login — and the shop floor must not reach
 * the back office. The layout above does check, but a Next layout does not
 * re-run on every navigation within it, so leaning on it is the hole this
 * line closes.
 */
export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string }>;
}) {
  const query = await searchParams;
  await requireRole(BACK_OFFICE_ROLES, "/admin/orders");
  const { store, pinned } = await requireKitchen(query.shop);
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

  /*
   * The stop switch lives here, beside the queue.
   *
   * It is the control somebody reaches for while looking at a screen full
   * of tickets they cannot cook — a fryer down, a delivery that did not
   * arrive — so it belongs on the same page rather than in a settings
   * screen nobody opens in a hurry.
   */
  const settings = await prisma.storeSettings.findMany({
    select: { storeSlug: true, orderingPaused: true, pausedMessage: true },
  });
  /*
   * Only the shops that take orders here. A stop switch for Sayreville
   * stops nothing — its customers are handed to its own ordering page,
   * which this site cannot pause — so offering one is a control that
   * lies about what it does.
   */
  const shops: ShopPause[] = STORES.filter((s) => switchable.includes(s.slug)).map((s) => {
    const row = settings.find((r) => r.storeSlug === s.slug);
    return {
      slug: s.slug,
      name: s.name,
      paused: row?.orderingPaused ?? false,
      message: row?.pausedMessage ?? null,
    };
  });

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6">
      {/* The same queue keeping itself current, without the chime: the
          shop's own tablet is already making that noise, and a second
          alarm on the manager's laptop is noise rather than information. */}
      <LiveQueue
        shop={store.slug}
        version={pulse.v}
        waiting={unaccepted}
        intervalMs={MANAGER_REFRESH_MS}
        sound={false}
      />
      <OrderQueue
        tickets={tickets}
        store={store}
        pinned={pinned}
        switchableShops={switchable}
        basePath="/admin/orders"
        footnote="The shops work from the same queue on their own tablets, which they unlock with the shop's PIN. Cancelling or flagging a refund asks for a name, because that screen is shared."
      />

      <h2 className="kuro-serif mt-10 mb-1 text-[21px] leading-none">Taking orders</h2>
      <p className="mb-3.5 text-[13.5px]" style={{ color: "var(--muted)" }}>
        Stopping takes effect on the next order anybody tries to place. Baskets already built
        are not thrown away — the customer is told why at the checkout.
      </p>
      <PauseSwitch shops={shops} />
    </main>
  );
}
