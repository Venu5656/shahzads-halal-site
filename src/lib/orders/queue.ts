import "server-only";
import { prisma } from "@/lib/db";
import type { KitchenOrder } from "@/components/kitchen/OrderCard";
import type { StoreSlug } from "@/lib/stores";

/**
 * One shop's live queue.
 *
 * Shared by the two screens that show it: the tablet on the counter, and the
 * manager's own copy inside the back office. One query, so the two can never
 * disagree about what is on the floor — a manager looking at a different set
 * of tickets from the shop he is ringing would be worse than no screen.
 */
export async function loadQueue(storeSlug: StoreSlug): Promise<KitchenOrder[]> {
  const orders = await prisma.order.findMany({
    where: {
      storeSlug,
      status: { in: ["PAID", "CONFIRMED", "PREPARING", "READY"] },
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      customerNameSnapshot: true,
      customerPhoneSnapshot: true,
      totalCents: true,
      discountCents: true,
      customerNote: true,
      createdAt: true,
      confirmedAt: true,
      refundRequestedAt: true,
      items: {
        select: { nameSnapshot: true, quantity: true, selectedOptions: true, note: true },
      },
    },
  });

  /*
   * Serialised for the client component: Dates do not cross the boundary
   * cleanly, and selectedOptions is loose JSON that is narrowed here rather
   * than trusted in the view.
   */
  const tickets: KitchenOrder[] = orders.map((o) => ({
    ...o,
    createdAt: o.createdAt.toISOString(),
    confirmedAt: o.confirmedAt?.toISOString() ?? null,
    refundRequestedAt: o.refundRequestedAt?.toISOString() ?? null,
    items: o.items.map((i) => ({
      nameSnapshot: i.nameSnapshot,
      quantity: i.quantity,
      note: i.note,
      selectedOptions: Array.isArray(i.selectedOptions)
        ? (i.selectedOptions as { groupName?: string; optionName?: string }[])
            .map((s) => s?.optionName)
            .filter((s): s is string => typeof s === "string" && s.length > 0)
        : [],
    })),
  }));

  /*
   * Ordered by what has to happen next rather than by time: new tickets
   * first because they are unacknowledged, then food being cooked, then food
   * sitting on the counter going cold. A strict time sort would bury a new
   * order under three that are already handled.
   */
  const rank: Record<string, number> = { PAID: 0, CONFIRMED: 1, PREPARING: 1, READY: 2 };
  tickets.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));
  return tickets;
}
