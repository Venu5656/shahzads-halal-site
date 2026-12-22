"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth/dal";
import { settlePaidOrder } from "./settle";
import { stripeConfiguredForStore } from "@/lib/payments/accounts";
import { clearCartFor } from "./place";
import { CART_COOKIE } from "@/lib/cart/cart";

/**
 * Mark an order paid without taking any money.
 *
 * DEVELOPMENT ONLY, and guarded three ways: it refuses in production, it
 * refuses once a Stripe key exists, and it will only touch an order belonging
 * to the person asking.
 *
 * It exists because the whole lifecycle — kitchen queue, points, refunds,
 * tracking — cannot be walked end to end until something can be "paid for",
 * and the Stripe account is still being created. Doing this by hand in the
 * database instead would skip settleOrderPoints, which is the part most worth
 * exercising.
 */
export async function simulatePayment(_prev: unknown, form: FormData) {
  if (process.env.NODE_ENV === "production") {
    return { ok: false as const, error: "Not available." };
  }
  const user = await requireUser("/account");
  const orderNumber = String(form.get("orderNumber") ?? "");

  const order = await prisma.order.findFirst({
    where: { orderNumber, userId: user.id, status: "PENDING_PAYMENT" },
    select: { id: true, storeSlug: true, subtotalCents: true, discountCents: true, pointsSpent: true },
  });
  if (!order) return { ok: false as const, error: "No unpaid order of yours by that number." };

  /*
   * Checked per shop, and after the order is found rather than before.
   * Which account applies depends on which shop the order belongs to —
   * one owner can be connected to Stripe while the other is not, and this
   * stand-in must stay available for the one that is not.
   */
  if (stripeConfiguredForStore(order.storeSlug)) {
    return { ok: false as const, error: "Stripe is connected for that shop — pay through Stripe instead." };
  }

  const cartKey = (await cookies()).get(CART_COOKIE)?.value ?? null;

  // The same settlement a real payment runs, which is the point of the
  // stand-in: it is worth nothing if it exercises different code.
  await settlePaidOrder({ orderId: order.id, cartKey });
  await clearCartFor(user.id, cartKey);
  revalidatePath(`/orders/${orderNumber}`);
  revalidatePath("/kitchen");
  revalidatePath("/account");
  return { ok: true as const };
}
