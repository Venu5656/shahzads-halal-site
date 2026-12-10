"use client";

import { useActionState } from "react";
import { savePrice } from "@/lib/menu/actions";

/**
 * One item's price, on its own form.
 *
 * Deliberately not one big form with one Save at the bottom. Shahzad changes
 * one price, behind the counter, on a phone, usually with one hand — and a
 * single form means every half-typed box on the page is submitted along with
 * the one he meant. A form per row also means the row that failed is the row
 * that says so.
 *
 * `store` is which shop's price this box holds, or null for the counter price
 * that every shop falls back to. The box shows what that shop CHARGES either
 * way, so the number in front of him is always the one a customer sees —
 * `ownPrice` is what says whether that number is this shop's own or inherited,
 * which is the difference between emptying the box meaning "no price" and
 * meaning "same as the counter".
 */
export function PriceForm({
  itemId,
  priceCents,
  store = null,
  storeName = null,
  ownPrice = true,
}: {
  itemId: string;
  /** What this shop charges: its own price, or the counter price. */
  priceCents: number | null;
  store?: string | null;
  storeName?: string | null;
  /** False when the number shown is inherited from the counter price. */
  ownPrice?: boolean;
}) {
  const [state, action, pending] = useActionState(savePrice, undefined);
  const current = priceCents === null ? "" : (priceCents / 100).toFixed(2);

  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="itemId" value={itemId} />
      {store ? <input type="hidden" name="store" value={store} /> : null}
      <div className="flex items-center gap-2">
        <div className="relative">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[15px]"
            style={{ color: "var(--muted)" }}
          >
            $
          </span>
          <input
            name="price"
            type="text"
            inputMode="decimal"
            // A numeric keypad, not a spinner: nobody taps a price up by steps
            // of one cent, and the arrows steal the tap target on a phone.
            aria-label={storeName ? `Price in dollars at ${storeName}` : "Price in dollars"}
            defaultValue={state?.values?.price ?? current}
            placeholder="—"
            maxLength={7}
            className="h-11 w-[104px] rounded-xl border pr-3 pl-7 text-[15.5px] outline-none"
            style={{
              borderColor: state?.error ? "var(--accent)" : "var(--line)",
              background: "rgb(242 236 228 / 0.04)",
              color: "var(--ink)",
            }}
          />
        </div>
        <button
          type="submit"
          disabled={pending}
          className="h-11 rounded-xl border px-4 text-[14px] font-semibold disabled:opacity-50"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
        >
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      {/* Whether this number is this shop's own or borrowed from the counter
          price. Without it he cannot tell why Paterson says $12.99, and so
          cannot tell whether changing the counter price will move it. */}
      {store && !state?.error && !state?.notice ? (
        <p className="text-[12px]" style={{ color: "var(--muted-dim)" }}>
          {ownPrice ? `${storeName} only` : "same as the counter"}
        </p>
      ) : null}
      {state?.error ? (
        <p role="alert" className="text-[13px]" style={{ color: "var(--accent)" }}>
          {state.error}
        </p>
      ) : null}
      {state?.notice ? (
        <p role="status" className="text-[13px]" style={{ color: "var(--muted)" }}>
          {state.notice}
        </p>
      ) : null}
    </form>
  );
}
