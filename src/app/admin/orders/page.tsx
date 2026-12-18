import type { Metadata } from "next";
import { requireKitchen } from "@/lib/auth/dal";
import { prisma } from "@/lib/db";
import { PauseSwitch, type ShopPause } from "@/components/admin/PauseSwitch";
import { STORES } from "@/lib/stores";
import { OrderQueue } from "@/components/kitchen/OrderQueue";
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
 * manager is allowed to see is decided in exactly one place. It returns
 * `pinned` for a staff login — which cannot reach this page anyway, since
 * the layout above it admits only the back office roles.
 */
export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string }>;
}) {
  const query = await searchParams;
  const { store, pinned } = await requireKitchen(query.shop, "/admin/orders");
  const tickets = await loadQueue(store.slug);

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
  const shops: ShopPause[] = STORES.map((s) => {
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
      <OrderQueue
        tickets={tickets}
        store={store}
        pinned={pinned}
        basePath="/admin/orders"
        footnote="The shops work from the same queue on their own tablets. Cancelling or flagging a refund asks for a name, because a shop login is shared."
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
