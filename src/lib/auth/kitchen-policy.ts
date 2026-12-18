import type { Role } from "@prisma/client";
import { DEFAULT_STORE, isStoreSlug, type StoreSlug } from "@/lib/stores";

/**
 * Who may act on which shop's orders.
 *
 * Two doors, and only two:
 *
 *   * **The tablet on the counter**, which has tapped this shop's six-digit
 *     PIN in this morning. It is not an account and has no name; the PIN
 *     session itself fixes the shop, so nothing the browser sends can widen
 *     it.
 *   * **A manager or the owner**, signed in properly, who may look at any
 *     shop because choosing one is navigation for them rather than a
 *     permission.
 *
 * STAFF is gone as a way in. It used to mean a shared account with an
 * address, a phone number and a password, for a tablet that has none of
 * those things — and every one of those was a thing to leak, reset or
 * forget. The PIN replaced it.
 *
 * Pure, and separate from the database on purpose: this is the one decision
 * in the system where being wrong hands a shop another shop's orders, so it
 * is worth being able to test every branch of it without standing up a
 * session.
 */

export type KitchenDecision =
  | { allowed: true; slug: StoreSlug; pinned: boolean }
  /**
   * Deliberately carries no detail. The caller turns this into a 404 or a
   * keypad, so the kitchen screen never tells an unauthorised visitor
   * whether it exists, which shop they guessed at, or whether the guess was
   * close.
   */
  | { allowed: false; reason: "no-pin" | "not-kitchen" | "wrong-shop" };

/**
 * `pinSessionSlug` is the shop whose PIN has been tapped in on this device,
 * or null. `role` is the signed-in user's, or null when nobody is signed in.
 *
 * The tablet is checked FIRST. A shop that has tapped its PIN in is the
 * common case by a very long way, and a manager who is also signed in on
 * the same device should not silently take the tablet off its own shop.
 */
export function decideKitchenAccess(
  pinSessionSlug: string | null | undefined,
  role: Role | null | undefined,
  requestedSlug: string | null | undefined,
): KitchenDecision {
  if (pinSessionSlug && isStoreSlug(pinSessionSlug)) {
    if (requestedSlug && requestedSlug !== pinSessionSlug) {
      // Refused rather than silently corrected — a redirect to the right
      // shop would hide both an honest bug and a deliberate probe.
      return { allowed: false, reason: "wrong-shop" };
    }
    return { allowed: true, slug: pinSessionSlug, pinned: true };
  }

  if (role === "MANAGER" || role === "OWNER") {
    // May look at any shop, but must be looking at one. An unrecognised slug
    // falls back instead of failing: for these roles choosing a shop is
    // navigation, not a permission decision.
    const slug = requestedSlug && isStoreSlug(requestedSlug) ? requestedSlug : DEFAULT_STORE;
    return { allowed: true, slug, pinned: false };
  }

  /*
   * Nobody. Distinguished from "not allowed" because the answers differ:
   * a device with no PIN session and no login gets the keypad, which is the
   * front door and not a refusal. A CUSTOMER — or a STAFF row left over
   * from the old model — is signed in as somebody who has no business here,
   * and gets the same 404 the manager area gives.
   */
  if (!role) return { allowed: false, reason: "no-pin" };
  return { allowed: false, reason: "not-kitchen" };
}
