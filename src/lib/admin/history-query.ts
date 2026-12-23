import "server-only";
import { prisma } from "@/lib/db";
import { historyWhere, PAGE_SIZE, summarise, type HistoryFilters, type HistoryRow } from "./history";

/**
 * The page of orders itself.
 *
 * Split from history.ts for one practical reason: that file's status
 * list and labels are needed by the filter bar, which runs in the
 * browser, and a module that imports the database cannot be imported
 * from a client component. Keeping the query here means the shared half
 * stays importable from both sides.
 */
export async function loadHistory(f: HistoryFilters) {
  const where = historyWhere(f);

  const [total, rows] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        orderNumber: true,
        storeSlug: true,
        customerNameSnapshot: true,
        createdAt: true,
        status: true,
        totalCents: true,
        refundedCents: true,
        items: { select: { nameSnapshot: true, quantity: true } },
      },
    }),
  ]);

  const list: HistoryRow[] = rows.map((o) => ({
    orderNumber: o.orderNumber,
    storeSlug: o.storeSlug,
    customerName: o.customerNameSnapshot,
    placedAt: o.createdAt,
    status: o.status,
    totalCents: o.totalCents,
    refundedCents: o.refundedCents,
    items: summarise(o.items),
  }));

  return { total, rows: list, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}
