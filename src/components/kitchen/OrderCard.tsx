"use client";

import { useActionState, useEffect, useState } from "react";
import type { OrderStatus } from "@prisma/client";
import { formatCents } from "@/lib/money";
import {
  acceptOrder,
  cancelForOutOfStock,
  flagRefundRequest,
  refundFromShop,
  markPickedUp,
  markReady,
} from "@/lib/orders/kitchen";

export type KitchenOrder = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  customerNameSnapshot: string;
  customerPhoneSnapshot: string;
  totalCents: number;
  discountCents: number;
  customerNote: string | null;
  createdAt: string;
  confirmedAt: string | null;
  refundRequestedAt: string | null;
  items: { nameSnapshot: string; quantity: number; selectedOptions: string[]; note: string | null }[];
};

/**
 * One ticket.
 *
 * Built for a tablet on a steel counter at two in the morning, read at arm's
 * length by somebody holding a knife in the other hand. So: one primary action,
 * sized to be hit without aiming, and everything destructive folded away behind
 * a deliberate tap.
 */
export function OrderCard({ order }: { order: KitchenOrder }) {
  const [showCancel, setShowCancel] = useState(false);
  const [showRefund, setShowRefund] = useState(false);

  /*
   * Flagged, and waiting on somebody who is not in this kitchen.
   *
   * Derived from the order rather than kept in local state, so it survives
   * the refresh that follows submitting and is the same answer on every
   * tablet looking at this ticket.
   */
  const awaitingManager = Boolean(order.refundRequestedAt);
  const [showPayBack, setShowPayBack] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: (id: string) => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true);
    setError(null);
    const result = await fn(order.id);
    if (!result.ok) setError(result.error ?? "That did not work.");
    setBusy(false);
  }

  const waiting = useMinutesSince(order.confirmedAt ?? order.createdAt);

  return (
    <article
      className="flex flex-col gap-3 rounded-2xl border p-4"
      style={{
        borderColor: order.status === "PAID" ? "var(--accent)" : "var(--line)",
        background: order.status === "PAID" ? "rgb(226 58 47 / 0.06)" : "transparent",
      }}
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[22px] font-bold leading-none">{order.orderNumber}</p>
          <p className="mt-1 text-[15px] opacity-80">{order.customerNameSnapshot}</p>
          <a href={`tel:${order.customerPhoneSnapshot}`} className="text-[14px] underline opacity-70">
            {order.customerPhoneSnapshot}
          </a>
        </div>
        <div className="text-right">
          <p className="text-[18px] font-semibold">{formatCents(order.totalCents)}</p>
          {order.discountCents > 0 && (
            <p className="text-[13px] opacity-70">reward −{formatCents(order.discountCents)}</p>
          )}
          {waiting !== null && <p className="text-[13px] opacity-60">{waiting} min</p>}
        </div>
      </header>

      <ul className="flex flex-col gap-1.5 border-t pt-3" style={{ borderColor: "var(--line)" }}>
        {order.items.map((item, i) => (
          <li key={i} className="text-[15px]">
            <span className="font-semibold">{item.quantity}×</span> {item.nameSnapshot}
            {item.selectedOptions.length > 0 && (
              <span className="opacity-70"> — {item.selectedOptions.join(", ")}</span>
            )}
            {item.note && <span className="block pl-5 text-[14px] italic opacity-80">“{item.note}”</span>}
          </li>
        ))}
      </ul>

      {order.customerNote && (
        <p
          className="rounded-lg px-3 py-2 text-[14px] italic"
          style={{ background: "rgb(232 179 60 / 0.14)" }}
        >
          {order.customerNote}
        </p>
      )}

      {awaitingManager && (
        <p className="text-[13px] font-semibold" style={{ color: "var(--accent)" }}>
          Refund flagged for the manager. Nothing more to do here.
        </p>
      )}

      {error && (
        <p role="alert" className="text-[14px] font-semibold" style={{ color: "var(--accent)" }}>
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2">
        {order.status === "PAID" && (
          <PrimaryButton busy={busy} onClick={() => run(acceptOrder)} label="Accept" />
        )}
        {order.status === "CONFIRMED" && (
          <PrimaryButton busy={busy} onClick={() => run(markReady)} label="Food is ready" />
        )}
        {order.status === "READY" && (
          <PrimaryButton busy={busy} onClick={() => run(markPickedUp)} label="Picked up" />
        )}

        {/*
          * Gone once it is the manager's to decide.
          *
          * Flagging used to leave every button exactly where it was, and
          * the form still open underneath — so the only sign anything had
          * happened was a line of text above three buttons that still
          * invited you to do it again. At one in the morning that reads as
          * "it did not work", and the next tap flags it twice or refunds
          * an order somebody has already escalated.
          */}
        {order.status !== "PICKED_UP" && order.status !== "CANCELLED" && !awaitingManager && (
          <div className="flex flex-wrap gap-2">
            <SmallButton onClick={() => setShowCancel((v) => !v)} label="Out of stock" />
            <SmallButton onClick={() => setShowRefund((v) => !v)} label="Wants a refund" />
            {/* The shop can settle its own mistake rather than telling a
                customer to come back when the manager is awake. */}
            <SmallButton onClick={() => setShowPayBack((v) => !v)} label="Refund it now" />
          </div>
        )}
      </div>

      {/* Closed by the same rule, so a form cannot outlive its buttons. */}
      {showCancel && !awaitingManager && <CancelForm orderId={order.id} />}
      {showRefund && !awaitingManager && <RefundForm orderId={order.id} />}
      {showPayBack && !awaitingManager && <PayBackForm orderId={order.id} />}
    </article>
  );
}

/**
 * Minutes since an instant, ticking.
 *
 * Read in an effect rather than during render: a clock read while rendering is
 * impure, and React is right to refuse it — two renders would disagree. The
 * side effect is the feature here, since a ticket that has been sitting for
 * eleven minutes should say so without anybody refreshing.
 */
function useMinutesSince(iso: string): number | null {
  // Null on the first render so the server and the client agree. A number here
  // would differ between the two and hydrate mismatched.
  const [minutes, setMinutes] = useState<number | null>(null);

  useEffect(() => {
    const at = new Date(iso).getTime();
    const tick = () => setMinutes(Math.max(0, Math.round((Date.now() - at) / 60_000)));
    tick();
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, [iso]);

  return minutes;
}

function PrimaryButton({
  busy,
  onClick,
  label,
}: {
  busy: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="rounded-xl py-4 text-[18px] font-bold transition-opacity disabled:opacity-50"
      style={{ background: "var(--accent)", color: "#fff" }}
    >
      {busy ? "…" : label}
    </button>
  );
}

function SmallButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex-1 rounded-lg border py-2.5 text-[14px] font-semibold"
      style={{ borderColor: "var(--line-strong)" }}
    >
      {label}
    </button>
  );
}

/**
 * The name field is compulsory, and it is the whole point of this form.
 *
 * One shared login per shop means the session says "Paterson" and nothing more.
 * On the two actions that move money, a typed name is the only record of who
 * did it — so the button cannot be reached without it.
 */
function CancelForm({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(cancelForOutOfStock, undefined);
  return (
    <form action={action} className="flex flex-col gap-2 rounded-xl border p-3"
      style={{ borderColor: "var(--accent)" }}>
      <input type="hidden" name="orderId" value={orderId} />
      <p className="text-[14px] opacity-80">
        Cancels the whole order and refunds it. The customer will need to order again.
      </p>
      <input
        name="staffName"
        required
        minLength={2}
        placeholder="Your name"
        autoComplete="off"
        className="rounded-lg border px-3 py-2.5 text-[16px]"
        style={{ borderColor: "var(--line-strong)", background: "transparent" }}
      />
      {state && !state.ok && (
        <p role="alert" className="text-[14px]" style={{ color: "var(--accent)" }}>
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg py-3 text-[16px] font-bold disabled:opacity-50"
        style={{ background: "var(--accent)", color: "#fff" }}
      >
        {pending ? "Cancelling…" : "Cancel and refund"}
      </button>
    </form>
  );
}

function RefundForm({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(flagRefundRequest, undefined);
  return (
    <form action={action} className="flex flex-col gap-2 rounded-xl border p-3"
      style={{ borderColor: "var(--line-strong)" }}>
      <input type="hidden" name="orderId" value={orderId} />
      <p className="text-[14px] opacity-80">
        This goes to the manager to decide. It does not refund anything now.
      </p>
      <input
        name="staffName"
        required
        minLength={2}
        placeholder="Your name"
        autoComplete="off"
        className="rounded-lg border px-3 py-2.5 text-[16px]"
        style={{ borderColor: "var(--line-strong)", background: "transparent" }}
      />
      <textarea
        name="note"
        required
        rows={2}
        placeholder="What did the customer say?"
        className="rounded-lg border px-3 py-2.5 text-[16px]"
        style={{ borderColor: "var(--line-strong)", background: "transparent" }}
      />
      {state && !state.ok && (
        <p role="alert" className="text-[14px]" style={{ color: "var(--accent)" }}>
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border py-3 text-[16px] font-bold disabled:opacity-50"
        style={{ borderColor: "var(--line-strong)" }}
      >
        {pending ? "Sending…" : "Send to manager"}
      </button>
    </form>
  );
}

/**
 * Put the money back, here and now.
 *
 * Separate from "wants a refund", which only raises a flag. The owner
 * decided a shop may settle its own mistake — a customer handed the wrong
 * food at two in the morning should not be told to come back when the
 * manager is awake — so this one moves real money.
 *
 * It is worded to be hard to press by accident, and it demands a name
 * before it will do anything, because one unlocked screen is shared by whoever
 * is on shift and that name is the only attribution the record will ever
 * have. The manager sees every one of these on the refunds screen after.
 */
function PayBackForm({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(refundFromShop, undefined);
  return (
    <form
      action={action}
      className="flex flex-col gap-2 rounded-xl border p-3"
      style={{ borderColor: "var(--accent)", background: "rgb(226 58 47 / 0.07)" }}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <p className="text-[14px] font-semibold" style={{ color: "var(--accent)" }}>
        This sends the whole amount back to the customer now.
      </p>
      <p className="text-[13px]" style={{ color: "var(--muted)" }}>
        It cannot be undone from this screen, and the manager will see it.
      </p>
      <input
        name="staffName"
        required
        minLength={2}
        placeholder="Your name"
        autoComplete="off"
        className="rounded-lg border px-3 py-2.5 text-[16px]"
        style={{ borderColor: "var(--line-strong)", background: "transparent" }}
      />
      {state && !state.ok && (
        <p role="alert" className="text-[14px]" style={{ color: "var(--accent)" }}>
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg py-3 text-[16px] font-bold disabled:opacity-50"
        style={{ background: "var(--accent-ink)", color: "#fff" }}
      >
        {pending ? "Refunding…" : "Refund the whole order"}
      </button>
    </form>
  );
}
