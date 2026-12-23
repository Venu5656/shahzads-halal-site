"use server";

import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { enqueueTicket } from "@/lib/printing/queue";

/**
 * Send a ticket to the kitchen printer again.
 *
 * The paper jams, somebody bins it with the packaging, the printer was
 * out of paper when the order came in. Before this the only way back was
 * to read the order off a screen and write it out by hand.
 *
 * It queues a ticket marked REPRINT, so whoever picks it up knows they
 * may be holding the second copy of an order already being cooked rather
 * than a new one. That word on the paper is the whole safety of this
 * button.
 */
export type ReprintResult = { ok: true; notice: string } | { ok: false; error: string };

export async function reprintTicket(_prev: unknown, raw: FormData): Promise<ReprintResult> {
  await requireRole(BACK_OFFICE_ROLES, "/admin/dashboard/history");

  const orderId = String(raw.get("orderId") ?? "");
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, orderNumber: true, storeSlug: true },
  });
  if (!order) return { ok: false, error: "That order no longer exists." };

  const settings = await prisma.storeSettings.findUnique({
    where: { storeSlug: order.storeSlug },
    select: { printerKeyHash: true },
  });
  if (!settings?.printerKeyHash) {
    return { ok: false, error: "That shop has no printer set up, so there is nowhere to send it." };
  }

  await enqueueTicket(order.id, true);
  return {
    ok: true,
    notice: `Queued. ${order.orderNumber} should print within a few seconds, marked REPRINT.`,
  };
}
