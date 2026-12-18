import type { Metadata } from "next";
import "../kuro.css";
import { logout } from "@/lib/auth/actions";
import { requireKitchen } from "@/lib/auth/dal";
import { OrderQueue } from "@/components/kitchen/OrderQueue";
import { loadQueue } from "@/lib/orders/queue";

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
 * rail down the side. A staff login physically cannot reach those — the
 * boundary is `User.storeSlug`, re-read from the database on every request
 * by `requireKitchen`.
 *
 * The same queue, with the manager's rail beside it, is at /admin/orders.
 * This page stays as it is because a tablet on a counter at one in the
 * morning should show the tickets and give nobody anything else to press.
 */
export default async function KitchenPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string }>;
}) {
  const query = await searchParams;
  const { store, user, pinned } = await requireKitchen(query.shop, "/kitchen");
  const tickets = await loadQueue(store.slug);

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-5">
      <OrderQueue
        tickets={tickets}
        store={store}
        pinned={pinned}
        basePath="/kitchen"
        footnote={`Signed in as ${
          user.role === "STAFF" ? `${store.name} shop login` : user.name
        }. Cancelling or flagging a refund asks for your name, because this login is shared.`}
        action={
          <form action={logout}>
            <button
              type="submit"
              className="rounded-full border px-3.5 py-2 text-[13px]"
              style={{ borderColor: "var(--line)", color: "var(--muted)" }}
            >
              Sign out
            </button>
          </form>
        }
      />
    </main>
  );
}
