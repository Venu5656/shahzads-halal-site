"use client";

import { useEffect, useState } from "react";

/**
 * How long is left to pay.
 *
 * An unpaid order holds its place for five minutes and is then cancelled,
 * which is only fair if the customer can see the clock. Without it the
 * first they know is an order that says "cancelled" when they come back
 * from their banking app.
 *
 * Starts as null and fills in after mount. The server and the browser do
 * not agree on "now" to the second, and rendering a different number on
 * each is a hydration mismatch — so the first paint says nothing and the
 * effect supplies the truth a tick later.
 */
export function PaymentCountdown({ expiresAt }: { expiresAt: string }) {
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const deadline = new Date(expiresAt).getTime();
    const tick = () => setLeft(Math.max(0, deadline - Date.now()));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  if (left === null) return null;

  if (left === 0) {
    return (
      <p
        className="rounded-xl px-4 py-3 text-[14px] font-semibold"
        style={{ background: "rgb(226 58 47 / 0.14)", color: "var(--accent)" }}
      >
        This order has run out of time and is being cancelled. Nothing has been charged — put it
        in the basket again when you are ready.
      </p>
    );
  }

  const seconds = Math.ceil(left / 1000);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  // The last minute is the one worth shouting about.
  const urgent = seconds <= 60;

  return (
    <p
      className="rounded-xl px-4 py-3 text-[13.5px]"
      style={{
        background: urgent ? "rgb(226 58 47 / 0.14)" : "rgb(242 236 228 / 0.04)",
        color: urgent ? "var(--accent)" : "var(--muted)",
      }}
    >
      <strong className="tabular-nums" style={{ color: urgent ? "var(--accent)" : "var(--ink)" }}>
        {clock}
      </strong>{" "}
      to pay before this order is released. Nothing is charged until you do.
    </p>
  );
}
