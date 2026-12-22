import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verifyWebhook } from "@/lib/payments/stripe";
import { accountOwnsStore, isStripeAccount, webhookSecretForAccount } from "@/lib/payments/accounts";
import { reverseOrderPoints } from "@/lib/loyalty/ledger";
import { settlePaidOrder } from "@/lib/orders/settle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stripe telling us what happened.
 *
 * ONE ENDPOINT PER ACCOUNT. Two owners share this site and each has their
 * own Stripe, so each points at its own URL —
 * /api/stripe/webhook/owner-a and /owner-b. The alternative, one URL and
 * a guess at which signing secret to try, is a guess made on the hot path
 * of money arriving.
 *
 * This endpoint is public, so the signature check is the only thing standing
 * between it and anybody marking any order paid. It runs before the body is
 * looked at, and the RAW text is what gets verified — parsing to JSON and
 * re-serialising changes the bytes and the signature would never match.
 *
 * Two events matter:
 *   checkout.session.completed — the money arrived. Mark paid, move points.
 *   charge.refunded            — money went back, possibly refunded directly
 *                                in Stripe rather than through our dashboard.
 *                                Without this the sales figures would drift
 *                                from the bank every time the owner used
 *                                Stripe out of habit.
 *
 * Everything here is idempotent. Stripe retries, and will happily deliver the
 * same event twice.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ account: string }> },
) {
  const { account } = await params;
  if (!isStripeAccount(account)) {
    return NextResponse.json({ error: "Unknown account." }, { status: 404 });
  }

  const secret = webhookSecretForAccount(account);
  if (!secret) {
    // Returning 200 would tell a prober the endpoint is live but unguarded.
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }

  const raw = await request.text();
  const verified = verifyWebhook(raw, request.headers.get("stripe-signature"), secret);
  if (!verified.ok) {
    return NextResponse.json({ error: verified.error }, { status: 400 });
  }

  let event: { id?: string; type?: string; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Unreadable body." }, { status: 400 });
  }

  const eventId = event.id;
  const object = event.data?.object ?? {};

  /*
   * Record the event id first.
   *
   * WebhookEvent has a unique id, so a duplicate delivery fails this insert and
   * we stop — rather than settling the same order's points twice. The check has
   * to come before the work, not after.
   */
  if (eventId) {
    try {
      await prisma.webhookEvent.create({ data: { id: eventId, type: event.type ?? "unknown" } });
    } catch {
      return NextResponse.json({ received: true, duplicate: true });
    }
  }

  if (event.type === "checkout.session.completed") {
    const orderId =
      (object.client_reference_id as string | undefined) ??
      ((object.metadata as Record<string, string> | undefined)?.orderId);
    const paymentIntentId = object.payment_intent as string | undefined;

    if (orderId) {
      /*
       * The order must belong to a shop THIS account owns.
       *
       * A valid signature proves who sent the event, never that the event
       * was theirs to send. Without this, owner B's Stripe — or anybody
       * holding owner B's signing secret — could mark New Brunswick's
       * orders paid and the food would go out unpaid for.
       */
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        select: { storeSlug: true },
      });
      if (!order || !accountOwnsStore(account, order.storeSlug)) {
        return NextResponse.json({ error: "Not this account's order." }, { status: 409 });
      }

      // One settlement path for every way an order becomes paid — see
      // settle.ts. Idempotent by its status guard, so a redelivered event
      // settles nothing twice even before the event table is consulted.
      await settlePaidOrder({ orderId, paymentIntentId: paymentIntentId ?? null });
    }
  }

  if (event.type === "charge.refunded") {
    const paymentIntentId = object.payment_intent as string | undefined;
    const refunded = Number(object.amount_refunded ?? 0);

    if (paymentIntentId && refunded > 0) {
      const order = await prisma.order.findFirst({
        where: { paymentIntentId },
        select: { id: true, totalCents: true, storeSlug: true },
      });
      // Same ownership rule as a payment: one owner's Stripe cannot write
      // refunds onto the other's orders.
      if (order && accountOwnsStore(account, order.storeSlug)) {
        await prisma.$transaction(async (tx) => {
          await tx.order.update({
            where: { id: order.id },
            data: {
              refundedCents: refunded,
              refundedAt: new Date(),
              refundResolvedAt: new Date(),
              ...(refunded >= order.totalCents ? { status: "REFUNDED" as const } : {}),
            },
          });
          if (refunded >= order.totalCents) {
            await reverseOrderPoints(tx, order.id, "Refunded in Stripe");
          }
        });
      }
    }
  }

  return NextResponse.json({ received: true });
}
