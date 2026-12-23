import type { Metadata } from "next";
import Link from "next/link";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { formatCents } from "@/lib/money";
import { CENTS_PER_POINT } from "@/lib/loyalty/rules";
import { serviceDayOf } from "@/lib/hours";
import { isStoreSlug, STORES, storeBySlug } from "@/lib/stores";
import { loadAnalytics, type ShopFilter } from "@/lib/admin/analytics";
import { resolvePeriod } from "@/lib/admin/periods";
import { DashboardFilters } from "@/components/admin/DashboardFilters";
import { BarsCompare, LineCompare } from "@/components/admin/charts/CompareCharts";

export const metadata: Metadata = {
  title: "Dashboard · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Sales, for one shop or for all of them.
 *
 * **Everything here is orders placed on this website.** DoorDash is a
 * separate channel with its own portal, and the two numbers are forty
 * times apart — so the page says which it is showing, near the top, where
 * nobody can miss it. Reading £36 as the night's trade when DoorDash did
 * £400 is the one misunderstanding that would make this screen worse than
 * no screen.
 *
 * Grouped by **trading night**: the kitchen shuts at 3 AM, so a Friday
 * that runs to 2 AM is one Friday, not a Friday and a dead Saturday
 * morning. DoorDash splits those two; this does not, and the owner's own
 * sense of "how did Friday go" is the one that is right.
 *
 * Both owners share this login and both see all three shops, which is
 * what was asked for. The shop list still comes from one function, so the
 * day that stops being true is a change in one place rather than six.
 */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; period?: string; from?: string; to?: string }>;
}) {
  await requireRole(BACK_OFFICE_ROLES, "/admin/dashboard");
  const query = await searchParams;

  const shop: ShopFilter = isStoreSlug(query.shop) ? query.shop : null;
  const period = resolvePeriod(query.period, serviceDayOf(), { from: query.from, to: query.to });
  const data = await loadAnalytics(period, shop, CENTS_PER_POINT);

  const where = shop ? storeBySlug(shop).name : "All stores";
  const money = (n: number) => formatCents(Math.round(n));
  const whole = (n: number) => String(Math.round(n));

  const historyHref = `/admin/dashboard/history?${new URLSearchParams({
    ...(shop ? { shop } : {}),
    period: period.key,
    ...(period.key === "custom" ? { from: period.from, to: period.to } : {}),
  })}`;

  return (
    <main className="mx-auto max-w-[1100px] px-6 pt-8 pb-24 sm:px-10">
      <p className="kuro-label kuro-label-accent">Manager</p>
      <h1 className="kuro-serif mt-4 text-[clamp(30px,4vw,46px)]">Takings.</h1>

      <p className="mt-3 max-w-[64ch] text-[15px]" style={{ color: "var(--muted)" }}>
        Orders placed <b>on this website</b> — DoorDash keeps its own figures in its own portal and
        nothing here counts them. Grouped by trading night, so a Friday running past midnight is one
        night rather than two. Tonight is {serviceDayOf()}.
      </p>

      <div className="mt-6">
        <DashboardFilters
          shops={STORES.map((s) => ({ slug: s.slug, name: s.name }))}
          shop={shop ?? ""}
          period={period.key}
        />
      </div>

      <p className="mt-4 text-[13.5px]" style={{ color: "var(--muted-dim)" }}>
        {where} · {period.label}
        {period.key !== "today" && period.key !== "yesterday" && ` · ${period.from} to ${period.to}`}
      </p>

      {/* ------------------------------------------------------- headline */}
      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <Stat
          label="Gross sales"
          value={money(data.headline.grossCents)}
          change={data.headline.grossChange}
          comparedWith={data.headline.comparedWith}
        />
        <Stat
          label="Total orders"
          value={String(data.headline.orders)}
          change={data.headline.ordersChange}
          comparedWith={data.headline.comparedWith}
        />
        <Stat
          label="Average order"
          value={money(data.headline.averageCents)}
          change={data.headline.averageChange}
          comparedWith={data.headline.comparedWith}
        />
      </div>

      {data.headline.orders === 0 && (
        <p
          className="mt-4 rounded-2xl border p-5 text-[15px]"
          style={{ borderColor: "var(--line)", color: "var(--muted)" }}
        >
          No orders in this window. The charts below are empty rather than hidden, so the shape of
          the page stays the same whichever night you look at.
        </p>
      )}

      {/* ---------------------------------------------------------- charts */}
      <div className="mt-6 flex flex-col gap-4">
        <LineCompare
          title="Sales by night"
          current={data.trend.map((p) => ({ label: p.day.slice(5), value: p.grossCents }))}
          previous={data.trendPrevious.map((p) => ({ label: p.day.slice(5), value: p.grossCents }))}
          currentLabel={period.label}
          previousLabel="Previous period"
          unit="money"
        />

        <div className="grid gap-4 lg:grid-cols-2">
          <BarsCompare
            title="Sales by day of week"
            current={data.byWeekday.current.map((b) => ({ label: b.label, value: b.grossCents }))}
            previous={data.byWeekday.previous.map((b) => ({ label: b.label, value: b.grossCents }))}
            currentLabel={period.label}
            previousLabel="Previous period"
            unit="money"
            compact
          />
          <LineCompare
            title="Sales by time of day"
            current={data.byHour.current.map((b) => ({ label: b.label, value: b.grossCents }))}
            previous={data.byHour.previous.map((b) => ({ label: b.label, value: b.grossCents }))}
            currentLabel={period.label}
            previousLabel="Previous period"
            unit="money"
            compact
          />
        </div>
      </div>

      {/* ------------------------------------- what DoorDash cannot tell him */}
      <h2 className="mt-9 text-[20px] font-bold">The rest of the night</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Small
          label="Kitchen speed"
          value={data.extras.kitchenMinutes === null ? "—" : `${data.extras.kitchenMinutes} min`}
          hint="accept to ready, middle order"
        />
        <Small
          label="Refunded"
          value={money(data.extras.refundedCents)}
          hint={`${data.extras.refundedOrders} order${data.extras.refundedOrders === 1 ? "" : "s"} · ${data.extras.cancelled} cancelled`}
        />
        <Small
          label="Repeat customers"
          value={`${data.extras.repeatCustomers} of ${data.extras.customers}`}
          hint="ordered more than once in this window"
        />
        {/* Points belong to a customer, not a shop, so this is only ever a
            whole-business figure and is left out when one shop is chosen
            rather than shown against money it does not belong to. */}
        {data.pointsOwedCents === null ? (
          <Small label="Points owed" value="—" hint="shown across all stores" />
        ) : (
          <Small
            label="Points owed"
            value={money(data.pointsOwedCents)}
            hint="rewards customers have not spent yet"
          />
        )}
      </div>

      {/* ----------------------------------------------------------- shops */}
      {shop === null && (
        <>
          <h2 className="mt-9 text-[20px] font-bold">By shop</h2>
          <ul className="mt-4 rounded-2xl border" style={{ borderColor: "var(--line)" }}>
            {data.shops.map((s, i) => (
              <li
                key={s.slug}
                className="flex items-baseline justify-between gap-4 px-5 py-3.5"
                style={{ borderTop: i === 0 ? undefined : "1px solid var(--line)" }}
              >
                <Link href={`/admin/dashboard?shop=${s.slug}&period=${period.key}`} className="text-[15.5px] underline-offset-4 hover:underline">
                  {s.name}
                </Link>
                <span className="text-[14px]" style={{ color: "var(--muted)" }}>
                  {s.orders} order{s.orders === 1 ? "" : "s"}
                </span>
                <span className="text-[16px] font-bold tabular-nums">{money(s.grossCents)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {/* ---------------------------------------------------------- dishes */}
      {data.dishes.length > 0 && (
        <>
          <h2 className="mt-9 text-[20px] font-bold">What sold</h2>
          <ul className="mt-4 rounded-2xl border" style={{ borderColor: "var(--line)" }}>
            {data.dishes.map((d, i) => (
              <li
                key={d.name}
                className="flex items-baseline justify-between gap-4 px-5 py-3"
                style={{ borderTop: i === 0 ? undefined : "1px solid var(--line)" }}
              >
                <span className="text-[15px]">{d.name}</span>
                <span className="text-[14px] tabular-nums" style={{ color: "var(--muted)" }}>
                  ×{d.quantity}
                </span>
                <span className="text-[15px] font-semibold tabular-nums">{money(d.grossCents)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {/* --------------------------------------------------------- history */}
      <div className="mt-10">
        <Link
          href={historyHref}
          className="kuro-cta inline-flex justify-center !py-3.5 !text-[15px]"
        >
          See order history →
        </Link>
        <p className="mt-2 text-[13px]" style={{ color: "var(--muted-dim)" }}>
          Every order for {where.toLowerCase() === "all stores" ? "all stores" : where}, over the
          same nights — searchable, and with the full detail of each one.
        </p>
      </div>

      <p className="sr-only">{whole(data.headline.orders)} orders in this window.</p>
    </main>
  );
}

/**
 * A headline figure and how it moved.
 *
 * The arrow is absent, not zero, when the window before had no trade at
 * all. "+∞%" and a quietly rounded "+100%" are both lies, and the first
 * weeks of a new shop are nothing but that case.
 */
function Stat({
  label,
  value,
  change,
  comparedWith,
}: {
  label: string;
  value: string;
  change: number | null;
  comparedWith: string;
}) {
  const up = change !== null && change > 0;
  const flat = change !== null && Math.abs(change) < 0.05;

  return (
    <div
      // A stable hook for the tests. The same figure also appears inside
      // each chart's table view, so matching on the text alone finds the
      // wrong one — and finds it hidden.
      data-stat={label}
      className="rounded-2xl border p-5"
      style={{ borderColor: "var(--line)", background: "var(--bg-panel)" }}
    >
      <p className="text-[13px]" style={{ color: "var(--muted)" }}>
        {label}
      </p>
      <p className="mt-1.5 text-[30px] leading-none font-bold tabular-nums">{value}</p>
      {change === null ? (
        <p className="mt-2.5 text-[12.5px]" style={{ color: "var(--muted-dim)" }}>
          Nothing in {comparedWith} to compare with
        </p>
      ) : (
        <p className="mt-2.5 text-[12.5px]" style={{ color: "var(--muted)" }}>
          <span
            className="font-semibold"
            style={{ color: flat ? "var(--muted)" : up ? "#0ca30c" : "var(--accent)" }}
          >
            {flat ? "no change" : `${up ? "▲" : "▼"} ${Math.abs(change).toFixed(1)}%`}
          </span>{" "}
          vs {comparedWith}
        </p>
      )}
    </div>
  );
}

function Small({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: "var(--line)" }}>
      <p className="text-[12.5px]" style={{ color: "var(--muted)" }}>
        {label}
      </p>
      <p className="mt-1 text-[22px] leading-none font-bold tabular-nums">{value}</p>
      <p className="mt-1.5 text-[12px]" style={{ color: "var(--muted-dim)" }}>
        {hint}
      </p>
    </div>
  );
}
