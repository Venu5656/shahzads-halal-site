"use client";

import { useActionState, useState } from "react";
import { formatCents } from "@/lib/money";
import { dismissRefundRequest, markRefunded } from "@/lib/orders/refunds";

export type RefundFlag = {
  id: string;
  orderNumber: string;
  storeName: string;
  customerName: string;
  customerPhone: string;
  totalCents: number;
  refundedCents: number;
  requestedAt: string;
  requestedByName: string | null;
  note: string | null;
  wasCancelled: boolean;
};

/**
 * One flag waiting on the manager.
 *
 * Shows the customer and the order together, because the decision needs both:
 * the owner said he wants "the customer details and order details" in front of
 * him before he moves any money.
 */
export function RefundRow({ flag }: { flag: RefundFlag }) {
  const [refundState, refundAction, refunding] = useActionState(markRefunded, undefined);
  const [dismissState, dismissAction, dismissing] = useActionState(dismissRefundRequest, undefined);
  const [showDecline, setShowDecline] = useState(false);

  const owed = flag.totalCents - flag.refundedCents;

  return (
    <li className="rounded-xl border p-4" style={{ borderColor: "var(--accent)" }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[16px] font-semibold">
            {flag.orderNumber}
            <span className="ml-2 font-normal opacity-60">{flag.storeName}</span>
            {flag.wasCancelled && (
              <span className="ml-2 rounded-full px-2 py-0.5 text-[12px] font-semibold"
                style={{ background: "rgb(226 58 47 / 0.18)" }}>
                out of stock
              </span>
            )}
          </p>
          <p className="mt-1 text-[14px]">
            {flag.customerName}{" "}
            <a href={`tel:${flag.customerPhone}`} className="underline opacity-70">
              {flag.customerPhone}
            </a>
          </p>
          <p className="mt-0.5 text-[13px] opacity-60">
            Flagged {new Date(flag.requestedAt).toLocaleString("en-US", { timeZone: "America/New_York" })}
            {flag.requestedByName && ` by ${flag.requestedByName}`}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[18px] font-semibold">{formatCents(owed)}</p>
          <p className="text-[13px] opacity-60">of {formatCents(flag.totalCents)}</p>
        </div>
      </div>

      {flag.note && (
        <p className="mt-3 rounded-lg px-3 py-2 text-[14px] italic"
          style={{ background: "rgb(232 179 60 / 0.14)" }}>
          {flag.note}
        </p>
      )}

      {(refundState && !refundState.ok) || (dismissState && !dismissState.ok) ? (
        <p role="alert" className="mt-2 text-[14px] font-semibold" style={{ color: "var(--accent)" }}>
          {(refundState && !refundState.ok && refundState.error) ||
            (dismissState && !dismissState.ok && dismissState.error)}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <form action={refundAction}>
          <input type="hidden" name="orderId" value={flag.id} />
          <input type="hidden" name="amountCents" value={owed} />
          <button
            type="submit"
            disabled={refunding}
            className="rounded-lg px-4 py-2.5 text-[15px] font-bold disabled:opacity-50"
            style={{ background: "var(--accent)", color: "#fff" }}
          >
            {refunding ? "Refunding…" : `Refund ${formatCents(owed)}`}
          </button>
        </form>

        <button
          type="button"
          onClick={() => setShowDecline((v) => !v)}
          className="rounded-lg border px-4 py-2.5 text-[15px] font-semibold"
          style={{ borderColor: "var(--line-strong)" }}
        >
          Turn down
        </button>
      </div>

      {showDecline && (
        <form action={dismissAction} className="mt-3 flex flex-col gap-2">
          <input type="hidden" name="orderId" value={flag.id} />
          <textarea
            name="note"
            required
            rows={2}
            placeholder="Why are you turning this down?"
            className="rounded-lg border px-3 py-2.5 text-[15px]"
            style={{ borderColor: "var(--line-strong)", background: "transparent" }}
          />
          <button
            type="submit"
            disabled={dismissing}
            className="self-start rounded-lg border px-4 py-2.5 text-[15px] font-semibold disabled:opacity-50"
            style={{ borderColor: "var(--line-strong)" }}
          >
            {dismissing ? "Saving…" : "Turn down and close"}
          </button>
        </form>
      )}
    </li>
  );
}
