import "server-only";
import { prisma } from "@/lib/db";
import { fmtHour, nyNow, orderingStatus } from "@/lib/hours";
import type { StoreSlug } from "@/lib/stores";

/**
 * May this shop take an order right now?
 *
 * Two different gates, one answer. The clock decides most nights: the
 * kitchen shuts at three and stops accepting online orders fifteen minutes
 * before that, so the last ticket can be cooked. The manual pause decides
 * the rest — a fryer out, a private party — and it wins over the clock,
 * because somebody pressed it on purpose.
 *
 * **The clock was not enforced anywhere before this.** `orderingStatus`
 * was used on the homepage to say "open until 3 AM" and nothing consulted
 * it when an order was actually placed, so a basket paid for at four in
 * the morning became a ticket nobody would see until lunchtime. The
 * checkout and the basket now both ask this, and `placeOrder` asks it
 * again at the moment of writing — because the first two are courtesy and
 * only the last one is a rule.
 */

export type OrderingWindow =
  | { open: true }
  | {
      open: false;
      /** `paused` — somebody stopped it. `closed` / `cutoff` — the clock. */
      reason: "paused" | "closed" | "cutoff";
      /** Said to the customer, as it is. */
      message: string;
    };

export async function orderingWindow(storeSlug: StoreSlug): Promise<OrderingWindow> {
  const settings = await prisma.storeSettings.findUnique({
    where: { storeSlug },
    select: { orderingPaused: true, pausedMessage: true },
  });

  if (settings?.orderingPaused) {
    return {
      open: false,
      reason: "paused",
      message: settings.pausedMessage ?? "The kitchen has stopped taking orders for now.",
    };
  }

  const status = orderingStatus(nyNow());
  if (status.canOrder) return { open: true };

  if (status.reason === "cutoff") {
    return {
      open: false,
      reason: "cutoff",
      message: `The kitchen is closing. The last order went in at ${fmtHour(
        status.lastOrderAt ?? 0,
      )} — we open again at ${fmtHour(status.opensAt ?? 0)}.`,
    };
  }

  return {
    open: false,
    reason: "closed",
    message: `The kitchen is closed. We open at ${fmtHour(status.opensAt ?? 0)}.`,
  };
}
