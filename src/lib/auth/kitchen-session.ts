import "server-only";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { randomToken, sha256 } from "./crypto";
import { baseCookieOptions, SECURE_COOKIES } from "./cookies";
import { requestMeta } from "./request";
import { isStoreSlug, type StoreSlug } from "@/lib/stores";
import { serviceDayOf } from "@/lib/hours";

/**
 * The tablet's session, which belongs to a shop rather than to a person.
 *
 * Same shape as the user session next door — a random token in the cookie,
 * only its SHA-256 in the database, so the row cannot be turned back into a
 * login — but with no account behind it. The shop floor is a place.
 *
 * **It ends on the trading day, not on a timer.** The day runs to 3 AM, so a
 * tablet that tapped in at eleven last night is still signed in at one this
 * morning and is NOT thrown out mid-service, which is exactly what a
 * 24-hour expiry would do. Come the next trading day it is dead, and
 * somebody taps the six digits in again before opening — which is the
 * routine the shop already has.
 *
 * `expiresAt` exists only so rows from a tablet nobody logged out of can be
 * swept later; it is not what the check turns on.
 */

export const KITCHEN_COOKIE = `${SECURE_COOKIES ? "__Host-" : ""}shz_kitchen`;

/** Long enough to cover any single trading day, with room for the sweeper. */
const KITCHEN_TTL_MS = 36 * 60 * 60 * 1000;

export type KitchenSession = { id: string; storeSlug: StoreSlug };

/** Open the shop for the day. Server actions and route handlers only. */
export async function startKitchenSession(storeSlug: StoreSlug): Promise<void> {
  const token = randomToken();
  const meta = await requestMeta();

  await prisma.kitchenSession.create({
    data: {
      id: sha256(token),
      storeSlug,
      serviceDay: serviceDayOf(),
      expiresAt: new Date(Date.now() + KITCHEN_TTL_MS),
      userAgent: meta.userAgent,
      ipHash: meta.ipHash,
    },
  });

  (await cookies()).set(KITCHEN_COOKIE, token, {
    ...baseCookieOptions,
    maxAge: KITCHEN_TTL_MS / 1000,
  });
}

/**
 * The shop this tablet is signed in to, or null.
 *
 * A session from a previous trading day is deleted rather than ignored, so
 * the table does not fill with yesterday's tablets and so "signed in" and
 * "row exists" never drift apart.
 */
export async function currentKitchenSession(): Promise<KitchenSession | null> {
  const token = (await cookies()).get(KITCHEN_COOKIE)?.value;
  if (!token || token.length > 128) return null;

  const id = sha256(token);
  const row = await prisma.kitchenSession.findUnique({ where: { id } });
  if (!row) return null;

  if (row.serviceDay !== serviceDayOf() || row.expiresAt.getTime() <= Date.now()) {
    await prisma.kitchenSession.deleteMany({ where: { id } });
    return null;
  }

  // A shop taken out of stores.ts should not keep a tablet alive.
  if (!isStoreSlug(row.storeSlug)) return null;

  return { id: row.id, storeSlug: row.storeSlug };
}

/** "Log off" at closing. Server actions only. */
export async function endKitchenSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(KITCHEN_COOKIE)?.value;
  if (token) await prisma.kitchenSession.deleteMany({ where: { id: sha256(token) } });
  jar.delete({ name: KITCHEN_COOKIE, path: "/" });
}

/**
 * Throw every tablet at this shop off.
 *
 * Called when the PIN changes, which is the only revocation this system has
 * and therefore has to be a real one: a new PIN that left last night's
 * tablets signed in would revoke nothing.
 */
export async function endAllKitchenSessions(storeSlug: string): Promise<void> {
  await prisma.kitchenSession.deleteMany({ where: { storeSlug } });
}
