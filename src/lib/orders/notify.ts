import "server-only";
import { prisma } from "@/lib/db";
import { absoluteUrl, sendMail } from "@/lib/email/mailer";
import {
  orderConfirmedEmail,
  orderReadyEmail,
  type OrderLine,
} from "@/lib/email/templates";
import { contactLine, fullAddress, storeBySlug } from "@/lib/stores";
import { PICKUP_LEAD_MINUTES, atShopClock } from "@/lib/hours";

/**
 * Telling the customer what the kitchen just did.
 *
 * Two emails, because there are two moments a person who is not looking at
 * the page needs to hear from us: the shop has started on it, and it is on
 * the counter. Texting is on hold, so these are the only reach we have.
 *
 * **Never throws, and never blocks the kitchen.** A tablet on a counter at
 * one in the morning must mark food ready whether or not a mail provider is
 * having a bad minute, so every failure here is logged and swallowed. The
 * customer still has the order page, which is the thing the email points at.
 *
 * **Sends once.** The stamp is written in the same update that claims the
 * send, with the column still null as the condition — so two taps, a
 * replayed webhook or a manager clearing a stuck ticket produce one email
 * between them, decided by the database rather than by this process.
 */

type Stamp = "confirmedNoticeAt" | "readyNoticeAt";

/**
 * Claim the right to send. Returns the order when this caller won the race,
 * null when somebody already sent it or there is nothing to send to.
 */
async function claim(orderId: string, stamp: Stamp) {
  const claimed = await prisma.order.updateMany({
    where: { id: orderId, [stamp]: null },
    data: { [stamp]: new Date() },
  });
  if (claimed.count !== 1) return null;

  return prisma.order.findUnique({
    where: { id: orderId },
    select: {
      orderNumber: true,
      storeSlug: true,
      subtotalCents: true,
      discountCents: true,
      taxCents: true,
      totalCents: true,
      pointsEarned: true,
      confirmedAt: true,
      customerNameSnapshot: true,
      user: { select: { email: true, name: true } },
      items: { select: { nameSnapshot: true, quantity: true, selectedOptions: true } },
    },
  });
}

/** Give the stamp back, so a send that never happened can be retried. */
async function release(orderId: string, stamp: Stamp): Promise<void> {
  await prisma.order.updateMany({ where: { id: orderId }, data: { [stamp]: null } });
}

function linesOf(items: { nameSnapshot: string; quantity: number; selectedOptions: unknown }[]): OrderLine[] {
  return items.map((i) => ({
    quantity: i.quantity,
    name: i.nameSnapshot,
    options: Array.isArray(i.selectedOptions)
      ? (i.selectedOptions as { optionName?: string }[])
          .map((s) => s?.optionName)
          .filter((s): s is string => typeof s === "string" && s.length > 0)
      : [],
  }));
}

/** The kitchen has accepted it: receipt, and when to come. */
export async function sendOrderConfirmed(orderId: string): Promise<void> {
  try {
    const order = await claim(orderId, "confirmedNoticeAt");
    if (!order) return;
    if (!order.user?.email) {
      await release(orderId, "confirmedNoticeAt");
      return;
    }

    const store = storeBySlug(order.storeSlug);
    const readyAt = new Date(
      (order.confirmedAt ?? new Date()).getTime() + PICKUP_LEAD_MINUTES * 60_000,
    );
    const trackUrl = absoluteUrl(`/orders/${order.orderNumber}`);

    const sent = await sendMail(
      orderConfirmedEmail({
        to: order.user.email,
        name: order.customerNameSnapshot || order.user.name,
        orderNumber: order.orderNumber,
        storeName: store.name,
        storeAddress: fullAddress(store),
        storeContact: contactLine(store),
        readyBy: atShopClock(readyAt),
        lines: linesOf(order.items),
        sums: {
          subtotalCents: order.subtotalCents,
          discountCents: order.discountCents,
          taxCents: order.taxCents,
          totalCents: order.totalCents,
        },
        pointsEarned: order.pointsEarned,
        trackUrl,
      }),
    );

    // A refused send is not a sent email. Hand the stamp back so the next
    // attempt — or a later sweep — can try again.
    if (!sent.ok) await release(orderId, "confirmedNoticeAt");
  } catch (error) {
    console.error("[notify] order confirmed:", (error as Error).message);
    await release(orderId, "confirmedNoticeAt").catch(() => {});
  }
}

/** It is on the counter. */
export async function sendOrderReady(orderId: string): Promise<void> {
  try {
    const order = await claim(orderId, "readyNoticeAt");
    if (!order) return;
    if (!order.user?.email) {
      await release(orderId, "readyNoticeAt");
      return;
    }

    const store = storeBySlug(order.storeSlug);
    const sent = await sendMail(
      orderReadyEmail({
        to: order.user.email,
        name: order.customerNameSnapshot || order.user.name,
        orderNumber: order.orderNumber,
        storeName: store.name,
        storeAddress: fullAddress(store),
        storeContact: contactLine(store),
        trackUrl: absoluteUrl(`/orders/${order.orderNumber}`),
      }),
    );
    if (!sent.ok) await release(orderId, "readyNoticeAt");
  } catch (error) {
    console.error("[notify] order ready:", (error as Error).message);
    await release(orderId, "readyNoticeAt").catch(() => {});
  }
}
