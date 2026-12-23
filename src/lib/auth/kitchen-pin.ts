import "server-only";
import { prisma } from "@/lib/db";
import { hashPassword, verifyPassword, decoyVerify } from "./password";
import { requestMeta } from "./request";
import { decidePinAttempt, pinLockoutMessage, pinProblem } from "./pin-policy";
import type { StoreSlug } from "@/lib/stores";
import { stripeConfiguredForStore } from "@/lib/payments/accounts";

/**
 * One six-digit PIN per shop, which is the whole of the shop-floor login.
 *
 * Hashed with the same scrypt as a password, not stored or compared as
 * digits. That matters more here than it does for a password: six digits is
 * a hundred thousand possibilities, so a stolen database of plain PINs is a
 * list of working keys to three shops, while a stolen database of scrypt
 * hashes is a very slow afternoon per shop.
 *
 * Wrong tries are counted against the SHOP, in the same LoginAttempt table
 * the password login uses, under an identifier that cannot collide with an
 * email address or a phone number. Per shop rather than per device on
 * purpose: five tries each for every browser that asks is not a limit.
 */

/** Namespaced so it can never be confused with somebody's address. */
export function pinAttemptKey(storeSlug: string): string {
  return `kitchen-pin:${storeSlug}`;
}

export type PinCheck =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Set or change a shop's PIN.
 *
 * Every tablet at that shop is thrown off at the same moment, because a new
 * PIN that left last night's sessions running would revoke nothing — and
 * revoking is the only reason to change one.
 */
export async function setKitchenPin(
  storeSlug: StoreSlug,
  pin: string,
  byName: string,
): Promise<PinCheck> {
  const problem = pinProblem(pin);
  if (problem) return { ok: false, error: problem };

  await prisma.storeSettings.update({
    where: { storeSlug },
    data: {
      kitchenPinHash: await hashPassword(pin),
      kitchenPinSetAt: new Date(),
      kitchenPinSetByName: byName.slice(0, 80),
    },
  });

  // The wrong-try counter is cleared too: a shop locked out at the keypad
  // must not stay locked out after the manager has fixed the problem by
  // giving them a new PIN.
  await prisma.loginAttempt.deleteMany({ where: { identifier: pinAttemptKey(storeSlug) } });

  return { ok: true };
}

/**
 * Check what was tapped in, and record the try either way.
 *
 * A shop with no PIN set is answered exactly as a wrong PIN is. Saying "no
 * PIN has been set here" to whoever is holding the tablet tells somebody
 * standing outside a shop which one has not been configured yet.
 */
export async function checkKitchenPin(storeSlug: StoreSlug, pin: string): Promise<PinCheck> {
  const meta = await requestMeta();
  const key = pinAttemptKey(storeSlug);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const failures = await prisma.loginAttempt.findMany({
    where: { identifier: key, success: false, createdAt: { gte: since } },
    select: { createdAt: true },
  });

  const allowed = decidePinAttempt(failures.map((f) => f.createdAt));
  if (!allowed.ok) return { ok: false, error: pinLockoutMessage(allowed.retryAfterSec) };

  const settings = await prisma.storeSettings.findUnique({
    where: { storeSlug },
    select: { kitchenPinHash: true },
  });

  // A shop with no PIN still costs a full scrypt, so the time taken does not
  // answer the question the response refuses to.
  const ok = settings?.kitchenPinHash
    ? await verifyPassword(pin, settings.kitchenPinHash)
    : await decoyVerify(pin);

  await prisma.loginAttempt.create({
    data: { identifier: key, ipHash: meta.ipHash, success: ok },
  });

  if (!ok) return { ok: false, error: "That PIN isn't right." };

  // A clean entry clears the count, so four fumbles over a week never add up
  // to a lockout on an ordinary morning.
  await prisma.loginAttempt.deleteMany({ where: { identifier: key, success: false } });

  return { ok: true };
}

/**
 * What each shop still needs before it can serve, for the rollout screen.
 *
 * The two readiness facts travel together because they fail the same way
 * from a customer's seat: an order placed and paid for that never becomes
 * food. No PIN and the counter cannot see the ticket; no Stripe key and
 * the money cannot be taken.
 */
export async function kitchenPinStatus() {
  const rows = await prisma.storeSettings.findMany({
    select: {
      storeSlug: true,
      kitchenPinHash: true,
      kitchenPinSetAt: true,
      kitchenPinSetByName: true,
      takesOrdersHere: true,
    },
  });
  return rows.map((r) => ({
    storeSlug: r.storeSlug,
    isSet: r.kitchenPinHash !== null,
    setAt: r.kitchenPinSetAt,
    setByName: r.kitchenPinSetByName,
    takesOrdersHere: r.takesOrdersHere,
    stripeReady: stripeConfiguredForStore(r.storeSlug),
  }));
}
