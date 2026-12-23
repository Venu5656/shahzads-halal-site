import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { serviceDayOf } from "@/lib/hours";
import { isStoreSlug } from "@/lib/stores";
import { resolvePeriod } from "@/lib/admin/periods";
import type { ShopFilter } from "@/lib/admin/analytics";
import {
  csvRow,
  historyWhere,
  isHistoryStatus,
  shopDateTime,
  statusLabel,
  summarise,
  type HistoryStatus,
} from "@/lib/admin/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The same orders, as a file for the accountant.
 *
 * Built from exactly the same `historyWhere` the table uses, so the CSV
 * can never quietly contain a different set of orders than the screen
 * the manager pressed the button on.
 *
 * It is NOT paginated. A page of fifty is right for reading and wrong for
 * a spreadsheet — somebody exporting a month wants the month, not its
 * first page. Capped so that a mis-set filter cannot try to stream the
 * entire history through a serverless function.
 */
const MAX_ROWS = 10_000;

export async function GET(request: Request) {
  await requireRole(BACK_OFFICE_ROLES, "/admin/dashboard/history");

  const url = new URL(request.url);
  const shopParam = url.searchParams.get("shop") ?? undefined;
  const shop: ShopFilter = isStoreSlug(shopParam) ? shopParam : null;
  const period = resolvePeriod(url.searchParams.get("period") ?? undefined, serviceDayOf(), {
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
  });
  const statusParam = url.searchParams.get("status");
  const status: HistoryStatus | null = isHistoryStatus(statusParam) ? statusParam : null;
  const search = (url.searchParams.get("q") ?? "").slice(0, 80);

  const orders = await prisma.order.findMany({
    where: historyWhere({ period, shop, status, search, page: 1 }),
    orderBy: { createdAt: "desc" },
    take: MAX_ROWS,
    select: {
      orderNumber: true,
      storeSlug: true,
      serviceDay: true,
      createdAt: true,
      status: true,
      customerNameSnapshot: true,
      customerPhoneSnapshot: true,
      subtotalCents: true,
      discountCents: true,
      taxCents: true,
      totalCents: true,
      refundedCents: true,
      pointsEarned: true,
      pointsSpent: true,
      items: { select: { nameSnapshot: true, quantity: true } },
    },
  });

  // Money in dollars with two decimals: this file is opened in a
  // spreadsheet and summed, and cents-as-integers would be summed wrong
  // by whoever opens it without reading the header.
  const money = (cents: number) => (cents / 100).toFixed(2);

  const lines = [
    csvRow([
      "Order",
      "Shop",
      "Trading night",
      "Date",
      "Time",
      "Status",
      "Customer",
      "Phone",
      "Items",
      "Subtotal",
      "Reward",
      "Tax",
      "Total",
      "Refunded",
      "Points earned",
      "Points spent",
    ]),
    ...orders.map((o) => {
      const when = shopDateTime(o.createdAt);
      return csvRow([
        o.orderNumber,
        o.storeSlug,
        o.serviceDay.toISOString().slice(0, 10),
        when.date,
        when.time,
        statusLabel(o.status),
        o.customerNameSnapshot,
        o.customerPhoneSnapshot,
        summarise(o.items),
        money(o.subtotalCents),
        money(o.discountCents),
        money(o.taxCents),
        money(o.totalCents),
        money(o.refundedCents),
        o.pointsEarned,
        o.pointsSpent,
      ]);
    }),
  ];

  const name = `orders-${shop ?? "all-stores"}-${period.from}-to-${period.to}.csv`;

  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      // The BOM is for Excel, which otherwise reads a UTF-8 name with an
      // accent in it as mojibake.
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
}
