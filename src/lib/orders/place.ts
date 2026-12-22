import "server-only";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { loadCart, type LoadedCart } from "@/lib/cart/cart";
import { quoteOrder, type Quote, type QuoteLine } from "@/lib/ordering/quote";
import { PAYMENT_WINDOW_MINUTES, serviceDayDate } from "@/lib/hours";
import { orderingWindow } from "./window";
import type { CurrentUser } from "@/lib/auth/dal";
import type { StoreSlug } from "@/lib/stores";

/**
 * Turning a basket into an order.
 *
 * The basket is re-read and re-priced here, from the database, for the shop
 * currently chosen. Nothing the browser submitted about prices is used. The
 * quote shown on the checkout page is a preview; this is the number charged.
 */

/** Short code for the counter and the customer: SH-4821. */
async function nextOrderNumber(): Promise<string> {
  // Random rather than sequential: a sequential number tells every customer
  // how many orders the shop takes, and collisions are handled by retrying.
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = `SH-${randomInt(1000, 9999)}`;
    const taken = await prisma.order.findUnique({
      where: { orderNumber: candidate },
      select: { id: true },
    });
    if (!taken) return candidate;
  }
  // Vanishingly unlikely, but a collision loop that gives up silently would
  // produce a duplicate-key crash at the worst moment.
  return `SH-${Date.now().toString().slice(-8)}`;
}

export type PlaceResult =
  | { ok: true; orderId: string; orderNumber: string; storeSlug: StoreSlug; quote: Quote }
  | { ok: false; error: string };

/** The basket as the quote engine wants it. */
export async function quoteCurrentCart(input: {
  pointsBalance: number;
  useReward: boolean;
  /**
   * A basket the caller has already loaded.
   *
   * The basket panel renders the lines and the money side by side, and
   * loading it twice to do that is two trips to the database for one screen.
   * Omitted, this loads it itself, which is what the checkout does.
   */
  cart?: LoadedCart;
}): Promise<{ quote: Quote; lines: QuoteLine[]; ready: boolean; subtotalCents: number }> {
  const cart = input.cart ?? (await loadCart());
  const [settings, window] = await Promise.all([
    prisma.storeSettings.findUnique({
      where: { storeSlug: cart.store },
      select: { taxRatePpm: true },
    }),
    orderingWindow(cart.store),
  ]);

  const lines: QuoteLine[] = cart.lines
    .filter((l) => l.priced !== null)
    .map((l) => ({
      quantity: l.quantity,
      lineTotalCents: l.priced!.lineTotalCents,
      isTaxable: l.item.isTaxable ?? true,
      categorySlug: l.item.categorySlug,
    }));

  return {
    quote: quoteOrder({
      lines,
      taxRatePpm: settings?.taxRatePpm ?? 66_250,
      pointsBalance: input.pointsBalance,
      useReward: input.useReward,
    }),
    lines,
    // Closed counts as not ready, the same as an empty basket does: the
    // clock shuts the kitchen as surely as a manager pressing stop.
    ready: cart.lines.length > 0 && !cart.hasProblems && window.open,
    subtotalCents: cart.subtotalCents,
  };
}

/**
 * Create the order, unpaid.
 *
 * Status starts at PENDING_PAYMENT with an `expiresAt`, so an abandoned
 * checkout is swept rather than sitting in the kitchen's queue forever. The
 * kitchen only ever sees PAID and beyond.
 *
 * Points are NOT moved here. They move when the payment lands, in
 * `settleOrderPoints`, because an order that is never paid for must not spend
 * somebody's reward.
 */
export async function placeOrder(
  user: CurrentUser,
  options: { useReward: boolean; note: string | null },
): Promise<PlaceResult> {
  const cart = await loadCart();
  if (cart.lines.length === 0) return { ok: false, error: "Your basket is empty." };
  if (cart.hasProblems) {
    return { ok: false, error: "Something in your basket has changed. Check it before paying." };
  }

  /*
   * The last word on whether this may exist.
   *
   * The checkout asks the same question before it draws a pay button, but
   * that was a courtesy: a basket can sit open across the 2:45 cutoff, and
   * a form posted after it has to be refused here or the shop finds a
   * ticket in the morning that nobody saw. Both the clock and the manual
   * pause are checked — see orderingWindow.
   */
  const window = await orderingWindow(cart.store);
  if (!window.open) return { ok: false, error: window.message };

  // The tax rate comes with the quote below; there is nothing else to read
  // from settings here now that the window answers for itself.
  const { quote } = await quoteCurrentCart({
    pointsBalance: user.pointsBalance,
    useReward: options.useReward,
  });

  const orderNumber = await nextOrderNumber();

  const order = await prisma.$transaction(async (tx) => {
    const created = await tx.order.create({
      data: {
        orderNumber,
        userId: user.id,
        storeSlug: cart.store,
        serviceDay: serviceDayDate(),
        status: "PENDING_PAYMENT",
        subtotalCents: cart.subtotalCents,
        discountCents: quote.discountCents + quote.goodwillCents,
        taxCents: quote.taxCents,
        totalCents: quote.totalCents,
        // Recorded now so a refund knows exactly what to reverse, even if the
        // rules change between paying and refunding.
        pointsSpent: quote.pointsSpent,
        customerNameSnapshot: user.name,
        customerPhoneSnapshot: user.phone,
        customerNote: options.note,
        // Five minutes to pay, counted down on the checkout and swept by
        // /api/cron/sweep-orders. See PAYMENT_WINDOW_MINUTES.
        expiresAt: new Date(Date.now() + PAYMENT_WINDOW_MINUTES * 60_000),
        items: {
          create: cart.lines
            .filter((l) => l.priced !== null)
            .map((l) => ({
              menuItemId: l.item.id,
              nameSnapshot: l.item.name,
              unitPriceCents: l.priced!.unitPriceCents,
              quantity: l.quantity,
              lineTotalCents: l.priced!.lineTotalCents,
              selectedOptions: l.priced!.selected,
              note: l.note,
            })),
        },
      },
      select: { id: true, orderNumber: true },
    });

    return created;
  });

  /*
   * The shop comes back with the order because the caller has to charge
   * the right owner's Stripe account, and this is the only place that
   * already knows which shop the basket belonged to.
   */
  return {
    ok: true,
    orderId: order.id,
    orderNumber: order.orderNumber,
    storeSlug: cart.store,
    quote,
  };
}

/**
 * Empty the basket once an order has been paid for.
 *
 * Separate from placing the order on purpose: a customer who abandons Stripe
 * must come back to a basket that still has their food in it, not an empty one
 * and an order they never paid for.
 */
export async function clearCartFor(userId: string, cartKey: string | null): Promise<void> {
  const cart = await prisma.cart.findFirst({
    where: cartKey ? { OR: [{ cartKey }, { userId }] } : { userId },
    select: { id: true },
  });
  if (cart) await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
}
