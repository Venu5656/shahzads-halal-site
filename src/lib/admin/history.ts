import type { Prisma } from "@prisma/client";
import { STORE_TIME_ZONE } from "@/lib/hours";
import type { ShopFilter } from "./analytics";
import type { Period } from "./periods";

/**
 * Every order, for looking one up.
 *
 * The question this answers is almost always the same: somebody is on the
 * phone saying they ordered on Tuesday and something was wrong. So it is
 * built around finding ONE order fast — by name, by number, by the last
 * digits of a phone — rather than around browsing.
 *
 * The live queue at /admin/orders is a different screen for a different
 * job and stays as it is: that one is about what the kitchen must do next,
 * this one is about what already happened.
 *
 * **Nothing here touches the database**, and it must stay that way: the
 * filter bar is a client component and imports the status list and the
 * labels from this file. One `import "server-only"` here and the whole
 * page 500s. The query itself lives next door in history-query.ts.
 */

export const PAGE_SIZE = 50;

/** The statuses worth filtering by, in the order they happen. */
export const HISTORY_STATUSES = [
  "PAID",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "PICKED_UP",
  "CANCELLED",
  "REFUNDED",
] as const;
export type HistoryStatus = (typeof HISTORY_STATUSES)[number];

export function isHistoryStatus(value: unknown): value is HistoryStatus {
  return typeof value === "string" && (HISTORY_STATUSES as readonly string[]).includes(value);
}

/** What the shop floor calls each state, rather than what the database does. */
export function statusLabel(status: string): string {
  return (
    {
      PENDING_PAYMENT: "Not paid",
      PAID: "Waiting for the kitchen",
      CONFIRMED: "Accepted",
      PREPARING: "Being cooked",
      READY: "Ready to collect",
      PICKED_UP: "Collected",
      CANCELLED: "Cancelled",
      REFUNDED: "Refunded",
    }[status] ?? status
  );
}

export type HistoryFilters = {
  period: Period;
  shop: ShopFilter;
  status: HistoryStatus | null;
  search: string;
  page: number;
};

/**
 * Build the where clause once, so the table, the count and the CSV can
 * never disagree about what is being looked at.
 *
 * A pending basket that was never paid for is not an order anybody is
 * phoning about, so it is left out unless it reached a real status.
 */
export function historyWhere(f: HistoryFilters): Prisma.OrderWhereInput {
  const search = f.search.trim();
  const digits = search.replace(/\D/g, "");

  return {
    serviceDay: {
      gte: new Date(`${f.period.from}T00:00:00Z`),
      lte: new Date(`${f.period.to}T00:00:00Z`),
    },
    ...(f.shop ? { storeSlug: f.shop } : {}),
    ...(f.status ? { status: f.status } : { status: { not: "PENDING_PAYMENT" } }),
    ...(search
      ? {
          OR: [
            { orderNumber: { contains: search, mode: "insensitive" } },
            { customerNameSnapshot: { contains: search, mode: "insensitive" } },
            // Only when they actually typed digits, or an empty string
            // would match every phone number in the table.
            ...(digits.length >= 3
              ? [{ customerPhoneSnapshot: { contains: digits } } as Prisma.OrderWhereInput]
              : []),
            { user: { email: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}

export type HistoryRow = {
  orderNumber: string;
  storeSlug: string;
  customerName: string;
  placedAt: Date;
  status: string;
  totalCents: number;
  refundedCents: number;
  items: string;
};

/** "2× Chicken over Rice +2 more" — enough to recognise an order at a glance. */
export function summarise(items: { nameSnapshot: string; quantity: number }[]): string {
  if (items.length === 0) return "—";
  const [first, ...rest] = items;
  const head = `${first!.quantity}× ${first!.nameSnapshot}`;
  return rest.length === 0 ? head : `${head} +${rest.length} more`;
}

/** Date and time in the shop's own zone — never the server's. */
export function shopDateTime(at: Date): { date: string; time: string } {
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: STORE_TIME_ZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(at);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: STORE_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
  return { date, time };
}

/**
 * One field of a CSV.
 *
 * Quoted whenever it could otherwise break the row, and a leading =, +, -
 * or @ is prefixed with a quote. That last one is not fussiness: a
 * customer called "+Ali" lands in a spreadsheet as a formula, and a CSV
 * of a restaurant's orders is opened in Excel every single time.
 */
export function csvField(value: string | number): string {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function csvRow(cells: (string | number)[]): string {
  return cells.map(csvField).join(",");
}
