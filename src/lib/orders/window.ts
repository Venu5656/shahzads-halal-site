import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { fmtHour, nyNow, orderingStatus } from "@/lib/hours";
import { STORES, type StoreSlug } from "@/lib/stores";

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
      /**
       * `not-here` — this shop has not been switched on yet and still
       * hands its orders to its own delivery page. `paused` — somebody
       * stopped it. `closed` / `cutoff` — the clock.
       */
      reason: "not-here" | "paused" | "closed" | "cutoff";
      /** Said to the customer, as it is. */
      message: string;
    };

export async function orderingWindow(storeSlug: StoreSlug): Promise<OrderingWindow> {
  const settings = await prisma.storeSettings.findUnique({
    where: { storeSlug },
    select: { takesOrdersHere: true, orderingPaused: true, pausedMessage: true },
  });

  /*
   * First, because it outranks everything else: a shop that has not been
   * switched on is not closed, slammed or out of hours. It simply does not
   * take orders here yet, and the customer belongs on its own ordering
   * page — which is where the whole site sent everybody before this.
   */
  if (!settings?.takesOrdersHere) {
    return {
      open: false,
      reason: "not-here",
      message: "This shop takes its orders on its own ordering page.",
    };
  }

  if (settings.orderingPaused) {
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

/**
 * Has this shop been switched on?
 *
 * Separate from `orderingWindow` because the menu asks a different
 * question from the checkout. A dish page needs to know which button to
 * draw — a basket, or the hand-off to this shop's own ordering page — and
 * that answer does not change at closing time: a shop we do not take
 * orders for is one we never take orders for, whatever the clock says.
 */
/*
 * Memoised per request, because two things ask it on the same page.
 *
 * The header needs it to decide whether to offer a basket at all, and the
 * menu and dish pages need it for the same reason one level down — so a
 * single view of /menu asked the identical question twice and paid for it
 * twice. React's `cache` is the whole fix: same request, one round trip.
 *
 * Not cached ACROSS requests. This is the switch that decides whether a
 * shop can be checked out with, and the day Sayreville goes live somebody
 * will flip it and immediately reload to check — a stale answer there
 * reads as the deploy having failed.
 */
export const shopTakesOrders = cache(async (storeSlug: StoreSlug): Promise<boolean> => {
  const settings = await prisma.storeSettings.findUnique({
    where: { storeSlug },
    select: { takesOrdersHere: true },
  });
  return settings?.takesOrdersHere ?? false;
});

/**
 * The shops this system actually takes orders for.
 *
 * The manager's order screen is built from this rather than from
 * stores.ts. Offering Sayreville and Paterson there is offering two
 * queues that can never hold anything and two stop switches that stop
 * nothing — those shops hand their customers to their own ordering page,
 * so there is no order of ours to see or to halt.
 *
 * It fixes itself at rollout: the day a shop is switched on it appears,
 * and until then it does not. A manager who needs a shop that is off can
 * still reach it by URL, which is the right balance — invisible in the
 * furniture, not forbidden.
 */
export async function shopsTakingOrders(): Promise<StoreSlug[]> {
  const rows = await prisma.storeSettings.findMany({
    where: { takesOrdersHere: true },
    select: { storeSlug: true },
  });
  // Ordered by stores.ts rather than by the database, so the row of shops
  // does not reshuffle itself between page loads.
  return STORES.filter((s) => rows.some((r) => r.storeSlug === s.slug)).map((s) => s.slug);
}
