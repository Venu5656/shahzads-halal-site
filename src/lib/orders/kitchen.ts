"use server";

import { revalidatePath } from "next/cache";
import type { OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireKitchen } from "@/lib/auth/dal";
import { reverseOrderPoints } from "@/lib/loyalty/ledger";
import { enqueueTicket } from "@/lib/printing/queue";
import { sendOrderConfirmed, sendOrderReady } from "./notify";
import { applyRefund } from "./refund-core";

/**
 * What the shop floor can do to an order.
 *
 * Three rules hold across every action here:
 *
 *  1. **The shop is re-checked on every call.** `requireKitchen` reads the
 *     boundary from the database; the order's own storeSlug is then compared to
 *     it. A form field saying which order to act on is not evidence of the
 *     right to act on it.
 *  2. **Transitions are guarded by the current status**, in the `where` clause
 *     rather than in an `if`. Two taps on a slow tablet then cannot advance an
 *     order twice, because the second update matches no rows.
 *  3. **A cancel or a refund demands a typed name.** There is one shared login
 *     per shop, so that name is the only attribution that exists.
 */

export type ActionResult = { ok: true } | { ok: false; error: string };

/** Load an order only if the caller's shop is the shop that owns it. */
async function orderInScope(orderId: string) {
  const { store, user } = await requireKitchen(null);
  const order = await prisma.order.findFirst({
    where: { id: orderId, storeSlug: store.slug },
    select: {
      id: true,
      status: true,
      storeSlug: true,
      totalCents: true,
      refundedCents: true,
      paymentIntentId: true,
      orderNumber: true,
    },
  });
  return { order, store, user };
}

function requireName(raw: FormData): string | null {
  const name = String(raw.get("staffName") ?? "").trim();
  if (name.length < 2 || name.length > 60) return null;
  return name;
}

/**
 * Move an order from one status to the next.
 *
 * `from` is part of the query, so the transition is atomic: whoever gets there
 * first wins and the loser is told the screen is stale rather than silently
 * overwriting a step.
 */
async function advance(
  orderId: string,
  from: OrderStatus,
  to: OrderStatus,
  stamp: "confirmedAt" | "readyAt" | "pickedUpAt",
): Promise<ActionResult> {
  const { order, store } = await orderInScope(orderId);
  if (!order) return { ok: false, error: "That order is not on this shop's screen." };

  const moved = await prisma.order.updateMany({
    where: { id: orderId, storeSlug: store.slug, status: from },
    data: { status: to, [stamp]: new Date() },
  });

  if (moved.count === 0) {
    return { ok: false, error: "Somebody already moved that order. Pull to refresh." };
  }

  revalidatePath("/kitchen");
  return { ok: true };
}

/**
 * Accept: the kitchen has seen it, and the 20-minute clock starts now.
 *
 * This is where the customer gets their receipt, because this is the moment
 * the checkout promised one — "we'll email you when the kitchen accepts it"
 * — and the moment their twenty minutes actually begins. Sending it when
 * the card cleared would start a clock nobody in the shop had looked at.
 */
export async function acceptOrder(orderId: string): Promise<ActionResult> {
  const result = await advance(orderId, "PAID", "CONFIRMED", "confirmedAt");
  // Only on a move this caller actually made. `advance` reports count 0 when
  // somebody else got there first, and that person's tap sends the email.
  if (result.ok) {
    await sendOrderConfirmed(orderId);
    /*
     * And the paper ticket, if that shop has a printer.
     *
     * Here rather than anywhere else for the same reason the receipt is
     * here: accepting is the moment the kitchen takes the order on, and a
     * ticket printed when the card cleared would be a ticket for food
     * nobody had agreed to cook yet.
     *
     * Queued, not printed — the printer collects it on its next poll. It
     * cannot fail this action: see enqueueTicket.
     */
    await enqueueTicket(orderId);
  }
  return result;
}

/** Ready: the food is on the counter, and the customer is told so. */
export async function markReady(orderId: string): Promise<ActionResult> {
  const result = await advance(orderId, "CONFIRMED", "READY", "readyAt");
  /*
   * Awaited, but it cannot fail this action: `sendOrderReady` swallows every
   * error and hands its stamp back. A tablet on a counter must mark food
   * ready whether or not a mail provider is having a bad minute.
   */
  if (result.ok) await sendOrderReady(orderId);
  return result;
}

export async function markPickedUp(orderId: string): Promise<ActionResult> {
  return advance(orderId, "READY", "PICKED_UP", "pickedUpAt");
}

/**
 * Cancel, because something is out of stock — the only reason staff may cancel.
 *
 * Cancels the whole order. One item being out does not produce a half order:
 * the customer who ordered a lamb platter does not want to be handed the fries,
 * and a partial refund would mean recalculating tax on the remainder. They are
 * asked to order again.
 *
 * The points are reversed here and now, in the same transaction as the status
 * change, so a customer never loses a saved-up reward because a later step
 * failed. The money is a separate problem — see below.
 */
export async function cancelForOutOfStock(_prev: unknown, raw: FormData): Promise<ActionResult> {
  const orderId = String(raw.get("orderId") ?? "");
  const staffName = requireName(raw);
  if (!staffName) return { ok: false, error: "Type your name before cancelling." };

  const { order, store } = await orderInScope(orderId);
  if (!order) return { ok: false, error: "That order is not on this shop's screen." };
  if (order.status === "CANCELLED") return { ok: true };
  if (order.status === "PICKED_UP") {
    return { ok: false, error: "That order has already been collected." };
  }

  await prisma.$transaction(async (tx) => {
    const moved = await tx.order.updateMany({
      where: {
        id: orderId,
        storeSlug: store.slug,
        status: { in: ["PAID", "CONFIRMED", "PREPARING", "READY"] },
      },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledByName: staffName,
      },
    });
    if (moved.count === 0) throw new Error("stale");

    await reverseOrderPoints(tx, orderId, `Cancelled — out of stock (${staffName})`);
  });

  /*
   * And the money goes back with it.
   *
   * Cancelling for stock is the shop's own mistake, so there is nothing for
   * the customer to ask for and nothing for a manager to approve — the one
   * case where a refund needs no second pair of eyes. Outside the
   * transaction above, because `applyRefund` talks to Stripe.
   *
   * If it fails, the cancel still stands and the order is flagged for the
   * manager instead. Visible beats silent: the food is already not coming.
   */
  const refunded = await applyRefund({
    orderId,
    amountCents: null,
    byName: staffName,
    reason: "Cancelled — out of stock",
  });

  if (!refunded.ok) {
    await prisma.order.update({
      where: { id: orderId },
      data: {
        refundRequestedAt: new Date(),
        refundRequestedByName: staffName,
        refundRequestNote: `Out of stock — cancelled by the shop. Refund owed in full. Automatic refund failed: ${refunded.error}`,
      },
    });
  }

  revalidatePath("/kitchen");
  revalidatePath("/admin/refunds");
  return { ok: true };
}

/**
 * A customer has asked for their money back.
 *
 * Staff record it; staff may not action it. It becomes a flag on the manager's
 * dashboard, and only a manager or the owner can refund against it. That was
 * the owner's explicit rule, and it is the only ceiling on a shared 2am login's
 * ability to move money.
 */
export async function flagRefundRequest(_prev: unknown, raw: FormData): Promise<ActionResult> {
  const orderId = String(raw.get("orderId") ?? "");
  const staffName = requireName(raw);
  const note = String(raw.get("note") ?? "").trim().slice(0, 500);
  if (!staffName) return { ok: false, error: "Type your name before logging this." };
  if (!note) return { ok: false, error: "Say what the customer asked for." };

  const { order } = await orderInScope(orderId);
  if (!order) return { ok: false, error: "That order is not on this shop's screen." };

  await prisma.order.update({
    where: { id: orderId },
    data: {
      refundRequestedAt: new Date(),
      refundRequestedByName: staffName,
      refundRequestNote: note,
      refundResolvedAt: null,
    },
  });

  revalidatePath("/kitchen");
  revalidatePath("/admin/refunds");
  return { ok: true };
}

/**
 * Put a customer's money back, from the shop's own tablet.
 *
 * The owner's rule changed on this one. It began as "staff flag, only a
 * manager pays", which is the safer shape — but it meant a customer handed
 * the wrong food at two in the morning was told to come back when the
 * manager was awake. A shop can now settle its own mistake on the spot.
 *
 * What keeps that safe is not a role, it is scope and attribution: a shop
 * login can only reach orders belonging to its own shop (`orderInScope`,
 * re-read from the database every call), and it cannot refund a penny
 * without typing a name onto the record. The manager still sees every one
 * of them on the refunds screen afterwards.
 */
export async function refundFromShop(_prev: unknown, raw: FormData): Promise<ActionResult> {
  const orderId = String(raw.get("orderId") ?? "");
  const staffName = requireName(raw);
  if (!staffName) return { ok: false, error: "Type your name before refunding." };

  const { order } = await orderInScope(orderId);
  if (!order) return { ok: false, error: "That order is not on this shop's screen." };
  if (order.refundedCents >= order.totalCents && order.totalCents > 0) {
    return { ok: false, error: "That order has already been refunded." };
  }

  const outcome = await applyRefund({
    orderId,
    amountCents: null,
    byName: staffName,
    reason: "Refunded by the shop",
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/kitchen");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/refunds");
  return { ok: true };
}
