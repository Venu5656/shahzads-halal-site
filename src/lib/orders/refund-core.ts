import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { reverseOrderPoints } from "@/lib/loyalty/ledger";
import { refundPayment } from "@/lib/payments/stripe";
import { secretKeyForStore } from "@/lib/payments/accounts";

/**
 * Putting money back, wherever the button was pressed.
 *
 * Two people do this from two screens — a shop from the kitchen tablet, a
 * manager from the back office — and they must do exactly the same thing to
 * the order, the points and Stripe. One function, so the two cannot drift
 * into two slightly different refunds; the screens differ only in who is
 * allowed to press and what gets written in `byName`.
 *
 * **The Stripe call is deliberately outside the transaction.** A network
 * call held open across a database transaction holds a row lock for as long
 * as Stripe is slow, and Stripe can be slow. So the money moves first and
 * the books are written after: if the write failed we would have refunded
 * without recording it, which the webhook reconciles — whereas recording a
 * refund that never happened is money the shop thinks it has returned and
 * has not.
 *
 * **Without Stripe keys it still works**, recording a refund somebody made
 * by hand in the Stripe dashboard. That is the flow the owner is using
 * today, and the same button lights up properly the moment the key lands.
 */

export type RefundOutcome =
  | { ok: true; refunded: number; viaStripe: boolean }
  | { ok: false; error: string };

export async function applyRefund(input: {
  orderId: string;
  /** Null means "whatever is left unrefunded". */
  amountCents: number | null;
  /** Typed by hand. The only attribution a shared shop screen has. */
  byName: string;
  /** Why, for the audit trail. */
  reason: string;
}): Promise<RefundOutcome> {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    select: {
      id: true,
      totalCents: true,
      refundedCents: true,
      status: true,
      storeSlug: true,
      paymentIntentId: true,
    },
  });
  if (!order) return { ok: false, error: "No such order." };

  const amount = input.amountCents ?? order.totalCents - order.refundedCents;
  if (!Number.isInteger(amount) || amount <= 0) {
    return { ok: false, error: "Enter a refund amount in cents." };
  }
  if (order.refundedCents + amount > order.totalCents) {
    return { ok: false, error: "That is more than the order was worth." };
  }

  /*
   * A free order — one a reward covered entirely — has no payment to
   * reverse. Cancelling it still has to give the points back, so this is
   * not an error; there is simply nothing for Stripe to do.
   */
  const chargeable = order.totalCents > 0 && Boolean(order.paymentIntentId);
  let viaStripe = false;

  /*
   * Refunded through the account that took the money. Reaching for the
   * other owner's key here would either fail outright or, worse, succeed
   * against an unrelated payment intent.
   */
  const refundKey = secretKeyForStore(order.storeSlug);

  if (chargeable && refundKey) {
    const sent = await refundPayment({
      secretKey: refundKey,
      paymentIntentId: order.paymentIntentId!,
      amountCents: amount,
      orderId: order.id,
    });
    if (!sent.ok) return { ok: false, error: sent.error };
    viaStripe = true;
  }

  const full = order.refundedCents + amount >= order.totalCents;

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.order.update({
      where: { id: order.id },
      data: {
        refundedCents: { increment: amount },
        refundedAt: new Date(),
        refundedByName: input.byName,
        refundResolvedAt: new Date(),
        // A partly refunded order is still the order it was. Only a full
        // refund changes what it IS, which is why the status moves only then.
        ...(full && order.status !== "CANCELLED" ? { status: "REFUNDED" as const } : {}),
      },
    });

    /*
     * Points come back only on a full refund. On a partial one the customer
     * did receive most of the food, and apportioning points to a part-refund
     * is a rule nobody has written — better to leave the balance alone than
     * to invent one here. `reverseOrderPoints` is idempotent, so a second
     * press cannot restore a reward twice.
     */
    if (full) {
      await reverseOrderPoints(tx, order.id, `${input.reason} (${input.byName})`);
    }
  });

  return { ok: true, refunded: amount, viaStripe };
}
