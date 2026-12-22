"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { setKitchenPin } from "@/lib/auth/kitchen-pin";
import { endAllKitchenSessions } from "@/lib/auth/kitchen-session";
import { requestMeta } from "@/lib/auth/request";
import { isStoreSlug, storeBySlug } from "@/lib/stores";

/**
 * The shop floor's PIN, and nothing else.
 *
 * This module used to create and switch off back-office accounts too. The
 * owner is the only person who opens the back office, so that was
 * machinery for a situation that does not exist — a second account to
 * forget the password to, and a switch nobody would ever throw.
 *
 * The PIN stays because it is the only credential anybody else in the
 * business holds: shared by whoever is on shift, written on things, and
 * takeable back only by changing it.
 *
 * Re-derives the actor from the session, like every action here. Nothing
 * about who may do what is taken from the form.
 */

export type PeopleResult = { ok: true; notice?: string } | { ok: false; error: string };

/**
 * Set or change a shop's kitchen PIN.
 *
 * The only control the shop floor has, and it does two jobs at once: it is
 * how a new shop is opened up, and it is how a PIN that has been seen by
 * somebody who no longer works there is revoked. Changing it throws every
 * tablet at that shop off, because a new PIN that left last night's screens
 * signed in would revoke nothing.
 *
 * A manager may set the PIN for any shop. That is wrong once the second
 * owner's shops are live on this system and is deliberately left for then,
 * along with the rest of the data separation between the two businesses —
 * see the note on StoreSettings.takesOrdersHere.
 */
export async function changeKitchenPin(_prev: unknown, raw: FormData): Promise<PeopleResult> {
  const actor = await requireRole(BACK_OFFICE_ROLES, "/admin/people");
  const storeSlug = String(raw.get("storeSlug") ?? "");
  const pin = String(raw.get("pin") ?? "").replace(/\D/g, "");

  if (!isStoreSlug(storeSlug)) return { ok: false, error: "Which shop?" };

  const result = await setKitchenPin(storeSlug, pin, actor.name);
  if (!result.ok) return { ok: false, error: result.error };

  // Every tablet at that shop, including one open on the counter right now.
  await endAllKitchenSessions(storeSlug);

  const meta = await requestMeta();
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "kitchen.pin",
      entityType: "StoreSettings",
      entityId: storeSlug,
      // The PIN itself is never written here, obviously — only that it moved.
      ipHash: meta.ipHash,
    },
  });

  revalidatePath("/admin/people");
  revalidatePath("/kitchen");
  return {
    ok: true,
    notice: `${storeBySlug(storeSlug).name}'s PIN is changed. Any tablet still signed in there has been logged off.`,
  };
}
