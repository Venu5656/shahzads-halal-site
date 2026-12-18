"use client";

import { useActionState } from "react";
import { simulatePayment } from "@/lib/orders/simulate";

/** Development stand-in for Stripe's hosted page. See simulate.ts. */
export function SimulatePayButton({ orderNumber }: { orderNumber: string }) {
  const [state, action, pending] = useActionState(simulatePayment, undefined);
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="orderNumber" value={orderNumber} />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg border-2 border-dashed py-3 text-[15px] font-bold disabled:opacity-50"
        style={{ borderColor: "var(--line-strong)" }}
      >
        {pending ? "Paying…" : "Simulate a successful payment (development only)"}
      </button>
      {state && !state.ok && (
        <p role="alert" className="mt-2 text-[14px]" style={{ color: "var(--accent)" }}>
          {state.error}
        </p>
      )}
    </form>
  );
}
