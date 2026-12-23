import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { formatCents } from "@/lib/money";
import { storeBySlug } from "@/lib/stores";
import { shopDateTime, statusLabel } from "@/lib/admin/history";
import { ReprintButton } from "@/components/admin/ReprintButton";

export const metadata: Metadata = {
  title: "Order · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * One order, in full.
 *
 * The screen for the phone call. Somebody has rung up about an order and
 * the manager needs, in one place: what they actually ordered including
 * the options, what they were charged, whether any of it has been given
 * back, and who did what and when. Spread across three screens that
 * conversation does not work.
 *
 * It is read-only except for one button. Refunds stay on the refunds
 * screen, where the rules about who may approve one already live; adding
 * a second way to move money would mean two places to get that wrong.
 */
export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ orderNumber: string }>;
}) {
  await requireRole(BACK_OFFICE_ROLES, "/admin/dashboard/history");
  const { orderNumber } = await params;

  const order = await prisma.order.findUnique({
    where: { orderNumber: decodeURIComponent(orderNumber) },
    select: {
      id: true,
      orderNumber: true,
      storeSlug: true,
      status: true,
      serviceDay: true,
      createdAt: true,
      confirmedAt: true,
      readyAt: true,
      pickedUpAt: true,
      cancelledAt: true,
      refundedAt: true,
      subtotalCents: true,
      discountCents: true,
      taxCents: true,
      totalCents: true,
      refundedCents: true,
      pointsEarned: true,
      pointsSpent: true,
      customerNameSnapshot: true,
      customerPhoneSnapshot: true,
      customerNote: true,
      cancelledByName: true,
      refundedByName: true,
      refundRequestNote: true,
      paymentMethod: true,
      user: { select: { email: true } },
      items: {
        select: {
          id: true,
          nameSnapshot: true,
          quantity: true,
          selectedOptions: true,
          note: true,
          lineTotalCents: true,
        },
      },
    },
  });

  if (!order) notFound();

  const shop = storeBySlug(order.storeSlug);
  const placed = shopDateTime(order.createdAt);

  const stamps: [string, Date | null, string | null][] = [
    ["Placed", order.createdAt, null],
    ["Accepted by the kitchen", order.confirmedAt, null],
    ["Ready", order.readyAt, null],
    ["Collected", order.pickedUpAt, null],
    ["Cancelled", order.cancelledAt, order.cancelledByName],
    ["Refunded", order.refundedAt, order.refundedByName],
  ];

  return (
    <main className="mx-auto max-w-[760px] px-6 pt-8 pb-24 sm:px-10">
      <Link href="/admin/dashboard/history" className="text-[14px] underline opacity-70">
        ← Order history
      </Link>

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="kuro-serif text-[clamp(28px,4vw,40px)]">{order.orderNumber}</h1>
        <span className="text-[14px] font-semibold">{statusLabel(order.status)}</span>
      </div>

      <p className="mt-1.5 text-[14.5px]" style={{ color: "var(--muted)" }}>
        {shop.name} · {placed.date} at {placed.time} · trading night{" "}
        {order.serviceDay.toISOString().slice(0, 10)}
      </p>

      {/* ------------------------------------------------------- the food */}
      <h2 className="mt-8 text-[17px] font-bold">What they ordered</h2>
      <ul className="mt-3 rounded-2xl border" style={{ borderColor: "var(--line)" }}>
        {order.items.map((item, i) => {
          const options = Array.isArray(item.selectedOptions)
            ? (item.selectedOptions as { optionName?: string }[])
                .map((o) => o?.optionName)
                .filter((o): o is string => typeof o === "string" && o.length > 0)
            : [];
          return (
            <li
              key={item.id}
              className="flex items-baseline justify-between gap-4 px-5 py-3.5"
              style={{ borderTop: i === 0 ? undefined : "1px solid var(--line)" }}
            >
              <div className="min-w-0">
                <p className="text-[15.5px] font-semibold">
                  <span style={{ color: "var(--muted)" }}>{item.quantity}×</span> {item.nameSnapshot}
                </p>
                {options.length > 0 && (
                  <p className="mt-0.5 text-[13px]" style={{ color: "var(--muted)" }}>
                    {options.join(" · ")}
                  </p>
                )}
                {item.note && (
                  <p className="mt-0.5 text-[13px] italic" style={{ color: "var(--muted-dim)" }}>
                    &ldquo;{item.note}&rdquo;
                  </p>
                )}
              </div>
              <p className="shrink-0 text-[15px] font-semibold tabular-nums">
                {formatCents(item.lineTotalCents)}
              </p>
            </li>
          );
        })}
      </ul>

      {order.customerNote && (
        <p
          className="mt-3 rounded-2xl border px-5 py-3.5 text-[14.5px]"
          style={{ borderColor: "var(--line)" }}
        >
          <b>Note for the kitchen:</b> {order.customerNote}
        </p>
      )}

      {/* ------------------------------------------------------ the money */}
      <h2 className="mt-8 text-[17px] font-bold">The money</h2>
      <dl className="mt-3 rounded-2xl border px-5 py-4" style={{ borderColor: "var(--line)" }}>
        <Money label="Subtotal" cents={order.subtotalCents} />
        {order.discountCents > 0 && (
          <Money label={`Reward (${order.pointsSpent} points)`} cents={-order.discountCents} />
        )}
        <Money label="Tax" cents={order.taxCents} />
        <Money label="Paid" cents={order.totalCents} strong />
        {order.refundedCents > 0 && <Money label="Refunded" cents={-order.refundedCents} accent />}
        {order.pointsEarned > 0 && (
          <div className="flex justify-between pt-2 text-[13.5px]" style={{ color: "var(--muted)" }}>
            <dt>Points earned</dt>
            <dd className="tabular-nums">{order.pointsEarned}</dd>
          </div>
        )}
        {order.paymentMethod && (
          <div className="flex justify-between pt-1 text-[13.5px]" style={{ color: "var(--muted)" }}>
            <dt>Paid by</dt>
            <dd>{order.paymentMethod.toLowerCase()}</dd>
          </div>
        )}
      </dl>

      {order.refundRequestNote && (
        <p
          className="mt-3 rounded-2xl border px-5 py-3.5 text-[14.5px]"
          style={{ borderColor: "var(--accent)", background: "rgb(226 58 47 / 0.07)" }}
        >
          <b>Reason given:</b> {order.refundRequestNote}
        </p>
      )}

      {/* --------------------------------------------------- the customer */}
      <h2 className="mt-8 text-[17px] font-bold">Who</h2>
      <dl className="mt-3 rounded-2xl border px-5 py-4 text-[14.5px]" style={{ borderColor: "var(--line)" }}>
        <Row label="Name" value={order.customerNameSnapshot} />
        <Row label="Phone" value={order.customerPhoneSnapshot} />
        <Row label="Email" value={order.user.email} />
      </dl>

      {/* ---------------------------------------------------- what happened */}
      <h2 className="mt-8 text-[17px] font-bold">What happened</h2>
      <ol className="mt-3 rounded-2xl border px-5 py-4" style={{ borderColor: "var(--line)" }}>
        {stamps
          .filter(([, at]) => at !== null)
          .map(([label, at, who]) => {
            const t = shopDateTime(at!);
            return (
              <li key={label} className="flex flex-wrap justify-between gap-2 py-1 text-[14.5px]">
                <span>
                  {label}
                  {who && <span style={{ color: "var(--muted)" }}> — by {who}</span>}
                </span>
                <span className="tabular-nums" style={{ color: "var(--muted)" }}>
                  {t.date} · {t.time}
                </span>
              </li>
            );
          })}
      </ol>

      <div className="mt-8">
        <ReprintButton orderId={order.id} orderNumber={order.orderNumber} />
      </div>
    </main>
  );
}

function Money({
  label,
  cents,
  strong,
  accent,
}: {
  label: string;
  cents: number;
  strong?: boolean;
  accent?: boolean;
}) {
  return (
    <div
      className="flex justify-between py-1"
      style={{
        fontSize: strong ? "16.5px" : "14.5px",
        fontWeight: strong ? 700 : 400,
        color: accent ? "var(--accent)" : undefined,
        borderTop: strong ? "1px solid var(--line)" : undefined,
        paddingTop: strong ? "0.6rem" : undefined,
        marginTop: strong ? "0.4rem" : undefined,
      }}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatCents(cents)}</dd>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-1">
      <dt style={{ color: "var(--muted)" }}>{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
