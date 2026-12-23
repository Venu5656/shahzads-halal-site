"use client";

import { useActionState } from "react";
import { reprintTicket } from "@/lib/admin/reprint";

/**
 * Put this order's ticket on the printer again.
 *
 * Deliberately plain and deliberately not confirmed. The worst it can do
 * is produce a sheet of paper, and a confirm dialog on something that
 * harmless only teaches people to click through dialogs.
 */
export function ReprintButton({ orderId, orderNumber }: { orderId: string; orderNumber: string }) {
  const [state, action, pending] = useActionState(reprintTicket, undefined);

  return (
    <form action={action}>
      <input type="hidden" name="orderId" value={orderId} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-full border px-5 py-2.5 text-[14px] font-semibold disabled:opacity-50"
        style={{ borderColor: "var(--line-strong)" }}
      >
        {pending ? "Sending…" : `Reprint ${orderNumber}`}
      </button>
      {state && (
        <p
          className="mt-2.5 text-[13.5px] font-semibold"
          style={{ color: state.ok ? "var(--ink)" : "var(--accent)" }}
        >
          {state.ok ? state.notice : state.error}
        </p>
      )}
    </form>
  );
}
