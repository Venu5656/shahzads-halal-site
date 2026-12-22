import type { Metadata } from "next";
import Link from "next/link";
import "../../kuro.css";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { RefundRow, type RefundFlag } from "@/components/admin/RefundRow";
import { storeBySlug } from "@/lib/stores";
import { formatCents } from "@/lib/money";

export const metadata: Metadata = {
  title: "Refunds · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * What the shops have flagged and the manager has not yet decided.
 *
 * Two kinds of flag land here and they are shown together on purpose:
 *
 *  - a customer asked for their money back, which staff may record but not act
 *    on, and
 *  - the shop cancelled an order because something was out of stock, which is
 *    the shop's own fault and owes a refund in full.
 *
 * The second kind is marked, because it needs no deliberation — it is a job,
 * not a decision.
 */
export default async function RefundsPage() {
  await requireRole(BACK_OFFICE_ROLES, "/admin/refunds");

  const open = await prisma.order.findMany({
    where: { refundRequestedAt: { not: null }, refundResolvedAt: null },
    orderBy: { refundRequestedAt: "asc" },
    select: {
      id: true,
      orderNumber: true,
      storeSlug: true,
      status: true,
      customerNameSnapshot: true,
      customerPhoneSnapshot: true,
      totalCents: true,
      refundedCents: true,
      refundRequestedAt: true,
      refundRequestedByName: true,
      refundRequestNote: true,
      cancelledAt: true,
    },
  });

  const flags: RefundFlag[] = open.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    storeName: storeBySlug(o.storeSlug).name,
    customerName: o.customerNameSnapshot,
    customerPhone: o.customerPhoneSnapshot,
    totalCents: o.totalCents,
    refundedCents: o.refundedCents,
    requestedAt: o.refundRequestedAt!.toISOString(),
    requestedByName: o.refundRequestedByName,
    note: o.refundRequestNote,
    wasCancelled: o.cancelledAt !== null,
  }));

  const owed = flags.reduce((sum, f) => sum + (f.totalCents - f.refundedCents), 0);

  return (
    <main className="mx-auto max-w-[860px] px-4 py-8">
      <header className="mb-6">
        <Link href="/admin" className="text-[14px] underline opacity-70">
          ← Manager area
        </Link>
        <h1 className="mt-2 text-[28px] font-bold leading-tight">Refunds to deal with</h1>
        {flags.length > 0 && (
          <p className="mt-1.5 text-[15px] opacity-70">
            {flags.length} waiting · {formatCents(owed)} owed in total
          </p>
        )}
      </header>

      {flags.length === 0 ? (
        <p className="rounded-xl border p-8 text-center text-[16px] opacity-60"
          style={{ borderColor: "var(--line)" }}>
          Nothing waiting. Anything the shops flag turns up here.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {flags.map((f) => (
            <RefundRow key={f.id} flag={f} />
          ))}
        </ul>
      )}

      <p className="mt-6 rounded-xl border p-4 text-[14px] opacity-75"
        style={{ borderColor: "var(--line)" }}>
        <b>Refunding here moves the money.</b> For a shop whose Stripe account is connected,
        pressing Refund sends it back through Stripe, takes the points off the customer and
        records it — all of it, in one go. Do <b>not</b> then refund the same order again in
        Stripe; that pays the customer twice.
        <br />
        <br />
        A refund you make directly in Stripe out of habit still shows up here on its own, so the
        books and the bank agree either way. And a shop with no Stripe account yet cannot move
        money from this screen at all — pressing Refund there records the decision and the points
        only, and the cash has to be handled at the counter.
      </p>
    </main>
  );
}
