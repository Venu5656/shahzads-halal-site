"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { isStoreSlug } from "@/lib/stores";

/**
 * Stop taking orders, and start again.
 *
 * The column existed and was enforced from the first day; nothing could
 * set it. That is the wrong half to have built: a restaurant's most
 * important control is the one that says "not tonight", and the only ways
 * to use it were a database client or a deploy.
 *
 * Per shop, because the reasons are per shop — a fryer is out in Paterson,
 * not in New Brunswick. The message is shown to the customer, so it is
 * worth typing something true in it: "closed for a private party" tells
 * somebody to come back tomorrow, "unavailable" tells them the site is
 * broken.
 *
 * Takes effect on the next order anybody tries to place. Baskets already
 * built are not destroyed — `placeOrder` refuses at the moment of placing,
 * which means a customer who was mid-checkout gets a sentence instead of
 * an empty cart.
 */

export type PauseResult = { ok: true } | { ok: false; error: string };

export async function setOrderingPaused(_prev: unknown, raw: FormData): Promise<PauseResult> {
  const user = await requireRole(BACK_OFFICE_ROLES, "/admin");
  const storeSlug = String(raw.get("storeSlug") ?? "");
  const paused = raw.get("paused") === "on" || raw.get("paused") === "true";
  const message = String(raw.get("pausedMessage") ?? "").trim().slice(0, 200);

  if (!isStoreSlug(storeSlug)) return { ok: false, error: "Which shop?" };

  /*
   * A pause with no reason is a dead end for whoever reads it, so one is
   * required — but only to pause. Reopening needs no explanation and must
   * never be blocked by a validation message.
   */
  if (paused && message.length < 4) {
    return { ok: false, error: "Say why, in a few words. The customer sees it." };
  }

  await prisma.storeSettings.update({
    where: { storeSlug },
    data: {
      orderingPaused: paused,
      pausedMessage: paused ? `${message} — ${user.name}` : null,
    },
  });

  // Every surface that quotes or takes an order.
  revalidatePath("/", "layout");
  return { ok: true };
}
