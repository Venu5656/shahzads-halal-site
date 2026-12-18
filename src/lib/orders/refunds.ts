"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { applyRefund } from "./refund-core";

/**
 * The manager's side of refunds.
 *
 * The shops can refund too now — the owner decided that, so a customer at
 * two in the morning is not told to come back tomorrow — but the two doors
 * are separate on purpose. A shop refunds its own order from its own
 * tablet, scoped to the shop whose PIN unlocked that screen; a manager
 * refunds anything from the back office. `requireRole` here is what keeps
 * an unlocked shop screen out of this one, rather than it being assumed
 * from which page called.
 *
 * Both doors go through `applyRefund`, so the money, the points and the
 * books move identically whichever was used.
 */

export type RefundResult = { ok: true } | { ok: false; error: string };

/**
 * Record that the money has gone back.
 *
 * Everything that matters happens in `applyRefund`: the Stripe refund when
 * a key is configured, the books, and the points. With no key it records a
 * refund the manager made by hand in the Stripe dashboard — the flow in use
 * today — and the same button does the whole job once the key lands.
 */
export async function markRefunded(_prev: unknown, raw: FormData): Promise<RefundResult> {
  const user = await requireRole(BACK_OFFICE_ROLES, "/admin/refunds");
  const orderId = String(raw.get("orderId") ?? "");
  const amountRaw = String(raw.get("amountCents") ?? "").trim();

  const outcome = await applyRefund({
    orderId,
    amountCents: amountRaw ? Number(amountRaw) : null,
    byName: user.name,
    reason: "Refunded",
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/admin/refunds");
  revalidatePath("/admin/orders");
  revalidatePath("/kitchen");
  return { ok: true };
}

/**
 * Close a request without paying it.
 *
 * Kept distinct from refunding: "we said no" and "we paid" must not look the
 * same a month later when somebody asks why a customer is unhappy.
 */
export async function dismissRefundRequest(_prev: unknown, raw: FormData): Promise<RefundResult> {
  const user = await requireRole(BACK_OFFICE_ROLES, "/admin/refunds");
  const orderId = String(raw.get("orderId") ?? "");
  const note = String(raw.get("note") ?? "").trim().slice(0, 500);
  if (!note) return { ok: false, error: "Say why it was turned down." };

  await prisma.order.update({
    where: { id: orderId },
    data: {
      refundResolvedAt: new Date(),
      refundRequestNote: `${note} — declined by ${user.name}`,
    },
  });

  revalidatePath("/admin/refunds");
  return { ok: true };
}
