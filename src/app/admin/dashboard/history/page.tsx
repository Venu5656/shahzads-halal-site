import type { Metadata } from "next";
import Link from "next/link";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { formatCents } from "@/lib/money";
import { serviceDayOf } from "@/lib/hours";
import { isStoreSlug, STORES, storeBySlug } from "@/lib/stores";
import { resolvePeriod } from "@/lib/admin/periods";
import type { ShopFilter } from "@/lib/admin/analytics";
import {
  isHistoryStatus,
  PAGE_SIZE,
  shopDateTime,
  statusLabel,
  type HistoryStatus,
} from "@/lib/admin/history";
import { loadHistory } from "@/lib/admin/history-query";
import { HistoryFilters } from "@/components/admin/HistoryFilters";

export const metadata: Metadata = {
  title: "Order history · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Every order that happened, for looking one up.
 *
 * Deliberately NOT a copy of DoorDash's table. Theirs carries fulfilment
 * status, fulfilment type and channel because on DoorDash those vary —
 * a driver's name, delivery against pickup, Marketplace against their
 * own storefront. Here every order is a customer collecting from the
 * counter, ordered on this website, with no driver in it. Those three
 * columns would be the same seven words on every row, pushing the
 * columns that do vary off the side of a phone.
 *
 * What is here instead is what differs between two rows and what
 * somebody on the phone will quote at you: the number, the name, when,
 * what they ordered, what state it ended in, and what it came to.
 */
export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{
    shop?: string;
    period?: string;
    from?: string;
    to?: string;
    status?: string;
    q?: string;
    page?: string;
  }>;
}) {
  await requireRole(BACK_OFFICE_ROLES, "/admin/dashboard/history");
  const query = await searchParams;

  const shop: ShopFilter = isStoreSlug(query.shop) ? query.shop : null;
  const period = resolvePeriod(query.period, serviceDayOf(), { from: query.from, to: query.to });
  const status: HistoryStatus | null = isHistoryStatus(query.status) ? query.status : null;
  const search = (query.q ?? "").slice(0, 80);
  const page = Math.max(1, Number(query.page) || 1);

  const { total, rows, pages } = await loadHistory({ period, shop, status, search, page });

  const carry = {
    ...(shop ? { shop } : {}),
    period: period.key,
    ...(status ? { status } : {}),
    ...(search ? { q: search } : {}),
  };
  const pageHref = (n: number) =>
    `/admin/dashboard/history?${new URLSearchParams({ ...carry, page: String(n) })}`;

  return (
    <main className="mx-auto max-w-[1100px] px-6 pt-8 pb-24 sm:px-10">
      <Link
        href={`/admin/dashboard?${new URLSearchParams({ ...(shop ? { shop } : {}), period: period.key })}`}
        className="text-[14px] underline opacity-70"
      >
        ← Takings
      </Link>
      <h1 className="kuro-serif mt-3 text-[clamp(28px,4vw,42px)]">Order history.</h1>
      <p className="mt-2.5 text-[15px]" style={{ color: "var(--muted)" }}>
        Orders placed on this website. Search by order number, name, phone or email.
      </p>

      <div className="mt-6">
        <HistoryFilters
          shops={STORES.map((s) => ({ slug: s.slug, name: s.name }))}
          shop={shop ?? ""}
          period={period.key}
          status={status ?? ""}
          search={search}
          exportHref={`/admin/dashboard/history/export?${new URLSearchParams(carry)}`}
        />
      </div>

      <p className="mt-4 text-[13.5px]" style={{ color: "var(--muted-dim)" }}>
        {total} order{total === 1 ? "" : "s"} · {shop ? storeBySlug(shop).name : "All stores"} ·{" "}
        {period.label}
        {search && ` · matching “${search}”`}
      </p>

      {rows.length === 0 ? (
        <p
          className="mt-6 rounded-2xl border p-8 text-center text-[15.5px]"
          style={{ borderColor: "var(--line)", color: "var(--muted)" }}
        >
          Nothing matches. Try a wider stretch of nights, or clear the search.
        </p>
      ) : (
        <>
          {/* One table that becomes a list of cards on a phone, rather than
              a table that scrolls sideways — the manager checks this on a
              phone as often as on a laptop. */}
          <ul className="mt-5 rounded-2xl border" style={{ borderColor: "var(--line)" }}>
            <li
              className="hidden gap-4 px-5 py-2.5 text-[12px] md:grid"
              style={{ gridTemplateColumns: "7rem 1fr 8.5rem 1fr 9rem 5.5rem", color: "var(--muted)" }}
            >
              <span>Order</span>
              <span>Customer</span>
              <span>When</span>
              <span>Items</span>
              <span>Status</span>
              <span className="text-right">Total</span>
            </li>

            {rows.map((row) => {
              const when = shopDateTime(row.placedAt);
              return (
                <li key={row.orderNumber} style={{ borderTop: "1px solid var(--line)" }}>
                  <Link
                    href={`/admin/dashboard/history/${row.orderNumber}`}
                    className="grid gap-1.5 px-5 py-3.5 transition-colors hover:bg-[rgb(242_236_228/0.03)] md:grid-cols-[7rem_1fr_8.5rem_1fr_9rem_5.5rem] md:items-baseline md:gap-4"
                  >
                    <span className="font-mono text-[13.5px] font-semibold">{row.orderNumber}</span>
                    <span className="text-[15px]">{row.customerName}</span>
                    <span className="text-[13px]" style={{ color: "var(--muted)" }}>
                      {when.date} · {when.time}
                    </span>
                    <span className="truncate text-[13.5px]" style={{ color: "var(--muted)" }}>
                      {row.items}
                    </span>
                    <span className="text-[13px]">
                      <Status status={row.status} refunded={row.refundedCents > 0} />
                    </span>
                    <span className="text-[15px] font-semibold tabular-nums md:text-right">
                      {formatCents(row.totalCents)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>

          {pages > 1 && (
            <nav className="mt-5 flex items-center justify-between text-[14px]">
              {page > 1 ? (
                <Link href={pageHref(page - 1)} className="underline">
                  ← Newer
                </Link>
              ) : (
                <span />
              )}
              <span style={{ color: "var(--muted)" }}>
                Page {page} of {pages} · {PAGE_SIZE} a page
              </span>
              {page < pages ? (
                <Link href={pageHref(page + 1)} className="underline">
                  Older →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </main>
  );
}

/**
 * The state, as a word rather than a colour.
 *
 * A refund is called out separately because it is the one thing a manager
 * is scanning this list for, and "Collected" on an order that was later
 * refunded would be true and useless.
 */
function Status({ status, refunded }: { status: string; refunded: boolean }) {
  const bad = status === "CANCELLED" || status === "REFUNDED" || refunded;
  return (
    <span
      className="rounded-full px-2.5 py-1 text-[12px] font-semibold"
      style={{
        background: bad ? "rgb(226 58 47 / 0.14)" : "rgb(242 236 228 / 0.06)",
        color: bad ? "var(--ink)" : "var(--muted)",
      }}
    >
      {refunded && status !== "REFUNDED" ? `${statusLabel(status)} · refunded` : statusLabel(status)}
    </span>
  );
}
