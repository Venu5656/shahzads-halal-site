import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { formatCents } from "@/lib/money";
import { STORES } from "@/lib/stores";
import { serviceDayOf } from "@/lib/hours";

export const metadata: Metadata = {
  title: "Dashboard · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Sales and takings.
 *
 * Only what reads straight off the order table and means something on day one.
 * Cohort retention, RFM and walk-in attribution are deliberately absent — the
 * owner parked them until about March, and at thirty customers a month they
 * would say nothing anyway.
 *
 * Everything is grouped by **service day**, not calendar day. The kitchen shuts
 * at 3am, so an order at 01:30 on Saturday belongs to Friday's takings. Split
 * by calendar day, every busy night would read as two quiet mornings.
 */

const PAID_STATUSES = ["PAID", "CONFIRMED", "PREPARING", "READY", "PICKED_UP"] as const;

export default async function DashboardPage() {
  await requireRole(BACK_OFFICE_ROLES, "/admin/dashboard");

  const since = new Date();
  since.setDate(since.getDate() - 30);

  const [paid, cancelled, refundsOwed, loyalty] = await Promise.all([
    prisma.order.findMany({
      where: { status: { in: [...PAID_STATUSES] }, createdAt: { gte: since } },
      select: {
        storeSlug: true,
        serviceDay: true,
        subtotalCents: true,
        discountCents: true,
        taxCents: true,
        totalCents: true,
        refundedCents: true,
        userId: true,
        confirmedAt: true,
        readyAt: true,
      },
    }),
    prisma.order.count({ where: { status: "CANCELLED", createdAt: { gte: since } } }),
    prisma.order.aggregate({
      where: { refundRequestedAt: { not: null }, refundResolvedAt: null },
      _count: true,
      _sum: { totalCents: true },
    }),
    prisma.loyaltyEvent.groupBy({
      by: ["kind"],
      where: { createdAt: { gte: since } },
      _sum: { points: true },
    }),
  ]);

  const gross = paid.reduce((s, o) => s + o.totalCents, 0);
  const refunded = paid.reduce((s, o) => s + o.refundedCents, 0);
  const net = gross - refunded;
  const tax = paid.reduce((s, o) => s + o.taxCents, 0);
  const rewards = paid.reduce((s, o) => s + o.discountCents, 0);
  const average = paid.length ? Math.round(gross / paid.length) : 0;

  // Per shop.
  const byStore = STORES.map((store) => {
    const mine = paid.filter((o) => o.storeSlug === store.slug);
    return {
      name: store.name,
      orders: mine.length,
      takings: mine.reduce((s, o) => s + o.totalCents, 0),
    };
  });

  // Per service day, newest first.
  const days = new Map<string, { orders: number; takings: number }>();
  for (const order of paid) {
    const key = order.serviceDay.toISOString().slice(0, 10);
    const row = days.get(key) ?? { orders: 0, takings: 0 };
    row.orders += 1;
    row.takings += order.totalCents;
    days.set(key, row);
  }
  const recentDays = [...days.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 10);

  // Kitchen speed, from accept to ready. Only orders that reached both.
  const cooked = paid
    .filter((o) => o.confirmedAt && o.readyAt)
    .map((o) => (o.readyAt!.getTime() - o.confirmedAt!.getTime()) / 60_000)
    .sort((a, b) => a - b);
  const medianMinutes = cooked.length ? Math.round(cooked[Math.floor(cooked.length / 2)]!) : null;

  // New versus returning, over the window.
  const firstSeen = new Map<string, number>();
  for (const o of paid) firstSeen.set(o.userId, (firstSeen.get(o.userId) ?? 0) + 1);
  const returning = [...firstSeen.values()].filter((n) => n > 1).length;

  const earned = loyalty.find((l) => l.kind === "EARN")?._sum.points ?? 0;
  const spent = Math.abs(loyalty.find((l) => l.kind === "SPEND")?._sum.points ?? 0);

  return (
    <main className="mx-auto max-w-[1100px] px-6 pt-8 pb-24 sm:px-10">
      <p className="kuro-label kuro-label-accent">Manager</p>
      <h1 className="kuro-serif mt-4 text-[clamp(30px,4vw,46px)]">Takings.</h1>
      <p className="mt-3 text-[15.5px]" style={{ color: "var(--muted)" }}>
        The last 30 days, by trading day — a night that runs past midnight counts as one night,
        not two. Today is {serviceDayOf()}.
      </p>

      {paid.length === 0 ? (
        <p className="mt-8 rounded-2xl border p-8 text-center text-[16px]"
          style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
          No paid orders yet. Everything here fills in on its own once they start coming through.
        </p>
      ) : (
        <>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Taken" value={formatCents(net)} hint={refunded > 0 ? `after ${formatCents(refunded)} refunded` : "30 days"} />
            <Stat label="Orders" value={String(paid.length)} hint={`${cancelled} cancelled`} />
            <Stat label="Average order" value={formatCents(average)} hint="including tax" />
            <Stat
              label="Kitchen speed"
              value={medianMinutes === null ? "—" : `${medianMinutes} min`}
              hint="accept to ready, middle order"
            />
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Sales tax collected" value={formatCents(tax)} hint="owed on, not yours" />
            <Stat label="Rewards given" value={formatCents(rewards)} hint={`${spent} points spent`} />
            <Stat label="Points earned" value={String(earned)} hint="by customers, 30 days" />
            <Stat
              label="Refunds waiting"
              value={String(refundsOwed._count)}
              hint={refundsOwed._count > 0 ? `${formatCents(refundsOwed._sum.totalCents ?? 0)} owed` : "nothing to do"}
              urgent={refundsOwed._count > 0}
            />
          </div>

          <section className="mt-10">
            <h2 className="text-[15px] font-bold uppercase tracking-wide" style={{ color: "var(--muted-dim)" }}>
              By shop
            </h2>
            <table className="mt-3 w-full text-[15px]">
              <tbody>
                {byStore.map((row) => (
                  <tr key={row.name} className="border-b" style={{ borderColor: "var(--line)" }}>
                    <td className="py-2.5">{row.name}</td>
                    <td className="py-2.5 text-right" style={{ color: "var(--muted)" }}>
                      {row.orders} order{row.orders === 1 ? "" : "s"}
                    </td>
                    <td className="py-2.5 text-right font-semibold">{formatCents(row.takings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="mt-10">
            <h2 className="text-[15px] font-bold uppercase tracking-wide" style={{ color: "var(--muted-dim)" }}>
              By night
            </h2>
            <table className="mt-3 w-full text-[15px]">
              <tbody>
                {recentDays.map(([day, row]) => (
                  <tr key={day} className="border-b" style={{ borderColor: "var(--line)" }}>
                    <td className="py-2.5">{day}</td>
                    <td className="py-2.5 text-right" style={{ color: "var(--muted)" }}>
                      {row.orders} order{row.orders === 1 ? "" : "s"}
                    </td>
                    <td className="py-2.5 text-right font-semibold">{formatCents(row.takings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <p className="mt-8 text-[14px]" style={{ color: "var(--muted)" }}>
            {returning} of {firstSeen.size} customers ordered more than once in this window.
            {firstSeen.size < 50 && " Too few to read much into yet."}
          </p>
        </>
      )}

      <p className="mt-10 rounded-2xl border p-5 text-[14px]"
        style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
        <b style={{ color: "var(--ink)" }}>Not here yet, on purpose.</b> Who stays month to month,
        which customers are worth an offer, and how many walk-ins the site converted all need a few
        thousand orders before they say anything true. The data is being collected from day one;
        these read properly from about month six.
      </p>
    </main>
  );
}

function Stat({
  label,
  value,
  hint,
  urgent,
}: {
  label: string;
  value: string;
  hint: string;
  urgent?: boolean;
}) {
  return (
    <div
      className="rounded-2xl border p-5"
      style={{
        borderColor: urgent ? "var(--accent)" : "var(--line)",
        background: urgent ? "rgb(226 58 47 / 0.08)" : "rgb(242 236 228 / 0.04)",
      }}
    >
      <p className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted-dim)" }}>
        {label}
      </p>
      <p className="mt-2 text-[28px] font-bold leading-none">{value}</p>
      <p className="mt-1.5 text-[13px]" style={{ color: "var(--muted)" }}>
        {hint}
      </p>
    </div>
  );
}
