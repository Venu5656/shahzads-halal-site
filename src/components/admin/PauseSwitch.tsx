"use client";

import { useActionState, useState } from "react";
import { setOrderingPaused } from "@/lib/orders/pause";

export type ShopPause = {
  slug: string;
  name: string;
  paused: boolean;
  message: string | null;
};

/**
 * "Stop taking orders."
 *
 * One row per shop, because the reason is always about one shop. A paused
 * shop is loud — red border, the reason quoted back — because the thing
 * that must never happen is a shop left closed overnight by accident.
 *
 * Pausing asks for a reason before it will do anything; reopening is one
 * tap and asks nothing, since nobody should have to argue with a form to
 * start selling food again.
 */
export function PauseSwitch({ shops }: { shops: ShopPause[] }) {
  return (
    <section className="flex flex-col gap-2.5">
      {shops.map((shop) => (
        <ShopRow key={shop.slug} shop={shop} />
      ))}
    </section>
  );
}

function ShopRow({ shop }: { shop: ShopPause }) {
  const [state, action, pending] = useActionState(setOrderingPaused, undefined);
  const [reason, setReason] = useState("");

  return (
    <form
      action={action}
      className="rounded-2xl border p-4"
      style={{
        borderColor: shop.paused ? "var(--accent)" : "var(--line)",
        background: shop.paused ? "rgb(226 58 47 / 0.07)" : "rgb(242 236 228 / 0.035)",
      }}
    >
      <input type="hidden" name="storeSlug" value={shop.slug} />
      <input type="hidden" name="paused" value={shop.paused ? "false" : "true"} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[16px] font-semibold">{shop.name}</p>
          <p className="mt-0.5 text-[13px]" style={{ color: shop.paused ? "var(--accent)" : "var(--muted)" }}>
            {shop.paused ? shop.message || "Not taking orders." : "Taking orders."}
          </p>
        </div>

        <button
          type="submit"
          disabled={pending}
          className="shrink-0 rounded-full px-4 py-2.5 text-[14px] font-bold disabled:opacity-50"
          style={
            shop.paused
              ? { background: "var(--accent-ink)", color: "#fff" }
              : { border: "1px solid var(--line-strong)", color: "var(--ink)" }
          }
        >
          {pending ? "One moment…" : shop.paused ? "Start taking orders" : "Stop taking orders"}
        </button>
      </div>

      {/* Only needed to stop. Reopening should never be gated on typing. */}
      {!shop.paused && (
        <input
          name="pausedMessage"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          placeholder="Why? The customer sees this — “fryer is down, back tomorrow”"
          className="mt-3 w-full rounded-xl border px-3.5 py-2.5 text-[14px]"
          style={{ borderColor: "var(--line)", background: "transparent" }}
        />
      )}

      {state && !state.ok && (
        <p role="alert" className="mt-2 text-[13px] font-semibold" style={{ color: "var(--accent)" }}>
          {state.error}
        </p>
      )}
    </form>
  );
}
