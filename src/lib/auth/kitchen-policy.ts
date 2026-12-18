import type { Role } from "@prisma/client";
import { DEFAULT_STORE, isStoreSlug, type StoreSlug } from "@/lib/stores";

/**
 * Who may act on which shop's orders.
 *
 * Pure, and separate from the database and the redirects on purpose: this is
 * the one decision in the system where being wrong hands a shared 2am login
 * another shop's orders, so it is worth being able to test every branch of it
 * without standing up a session.
 *
 * Follows the same shape as decideLogin and decideSend elsewhere in this folder.
 */

export type KitchenDecision =
  | { allowed: true; slug: StoreSlug; pinned: boolean }
  /**
   * Deliberately carries no detail. The caller turns this into a 404, so the
   * kitchen screen never tells an unauthorised visitor whether it exists, which
   * shop they guessed at, or whether the guess was close.
   */
  | { allowed: false; reason: "not-kitchen" | "no-shop" | "wrong-shop" };

export function decideKitchenAccess(
  role: Role,
  userStoreSlug: string | null | undefined,
  requestedSlug: string | null | undefined,
): KitchenDecision {
  if (role === "STAFF") {
    // The login itself fixes the shop. Nothing the browser sends can widen it.
    if (!userStoreSlug || !isStoreSlug(userStoreSlug)) {
      // No shop, or a shop that has been removed from stores.ts. Seeing nothing
      // is the safe direction; falling back to a default would quietly grant
      // New Brunswick's queue to somebody who was never given a shop.
      return { allowed: false, reason: "no-shop" };
    }
    if (requestedSlug && requestedSlug !== userStoreSlug) {
      // Refused rather than silently corrected — a redirect to the right shop
      // would hide both an honest bug and a deliberate probe.
      return { allowed: false, reason: "wrong-shop" };
    }
    return { allowed: true, slug: userStoreSlug, pinned: true };
  }

  if (role === "MANAGER" || role === "OWNER") {
    // May look at any shop, but must be looking at one. An unrecognised slug
    // falls back instead of failing: for these roles choosing a shop is
    // navigation, not a permission decision.
    const slug = requestedSlug && isStoreSlug(requestedSlug) ? requestedSlug : DEFAULT_STORE;
    return { allowed: true, slug, pinned: false };
  }

  // CUSTOMER, and anything added to the Role enum later. A new role gets no
  // access until somebody writes it in here, which is the right default.
  return { allowed: false, reason: "not-kitchen" };
}
