import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { storeBySlug, type Store } from "@/lib/stores";
import { decideKitchenAccess } from "./kitchen-policy";
import { currentKitchenSession } from "./kitchen-session";
import { SESSION_COOKIE } from "./cookies";
import { validateSessionToken } from "./session";

/**
 * The data access layer: the ONLY place that decides who the current user is.
 * Every page, server action and route handler that needs a user goes through
 * here — the proxy's cookie check is just a fast pre-filter, never the gate.
 */

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** The signed-in user, or null. Memoised per request. */
export const getCurrentUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const result = await validateSessionToken(token);
  return result?.user ?? null;
});

/** The signed-in user, or a redirect to /login that comes back here afterwards. */
export async function requireUser(returnTo = "/admin"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  return user;
}

/**
 * The signed-in user if they hold one of `roles`. Anyone else gets a 404 rather
 * than a 403, so the manager area does not advertise that it exists.
 */
export async function requireRole(roles: Role[], returnTo = "/admin"): Promise<CurrentUser> {
  const user = await requireUser(returnTo);
  if (!roles.includes(user.role)) notFound();
  return user;
}

/**
 * The back office: prices, offers, subscribers, the dashboard.
 *
 * Named for what it is rather than "staff", because STAFF is now a real role
 * that must NOT be in here. A shop-floor login reaching the price editor at 2am
 * is the thing this list exists to prevent.
 */
export const BACK_OFFICE_ROLES: Role[] = ["MANAGER", "OWNER"];

export type KitchenAccess = {
  /** The signed-in manager or owner, or null when this is a tablet on a PIN. */
  user: CurrentUser | null;
  /** The shop whose orders this request may touch. */
  store: Store;
  /** True when the PIN session fixes the shop and no URL can change it. */
  pinned: boolean;
};

/**
 * The kitchen screen's gate: who is asking, and which shop they may act on.
 *
 * Two ways in — a tablet that has tapped this shop's PIN in, or a manager
 * signed in properly — and both are resolved from the server on every
 * request. Not from the URL, not from a cookie that says which shop: the
 * PIN session row holds the shop, and the row is read fresh each time.
 *
 * A mismatch gets `notFound()`, not a redirect to the right shop. A silent
 * correction would hide both an honest bug and a deliberate probe; a 404 is
 * noticed.
 *
 * `allowKeypad` is what separates the page from the actions behind it. The
 * page wants to show a keypad to a tablet that has not signed in yet; an
 * action being called by one must simply fail, because an unlocked screen
 * is the only thing that should ever be able to accept an order.
 */
export async function requireKitchen(
  requestedSlug: string | null | undefined,
): Promise<KitchenAccess> {
  const resolved = await resolveKitchen(requestedSlug);
  if (!resolved.allowed) notFound();
  return resolved.access;
}

/**
 * The same decision, with the reason kept, so the page can tell the two
 * kinds of "no" apart.
 *
 * They are not the same thing and must not look the same:
 *
 *   * **no-pin** is the ordinary state of this screen every morning. It is
 *     the front door, and it gets the keypad.
 *   * **wrong-shop** is a tablet signed in at one shop asking for another's
 *     orders, and **not-kitchen** is somebody signed in who has no business
 *     here. Both get a 404 — showing either of them a keypad would quietly
 *     hide a probe behind a screen that looks merely logged out.
 */
export type KitchenResolution =
  | { allowed: true; access: KitchenAccess }
  | { allowed: false; reason: "no-pin" | "not-kitchen" | "wrong-shop" };

export async function resolveKitchen(
  requestedSlug: string | null | undefined,
): Promise<KitchenResolution> {
  const [session, user] = await Promise.all([currentKitchenSession(), getCurrentUser()]);
  const decision = decideKitchenAccess(session?.storeSlug, user?.role, requestedSlug);
  if (!decision.allowed) return { allowed: false, reason: decision.reason };

  return {
    allowed: true,
    access: {
      // Only a real back-office login carries a user. A tablet has none,
      // which is why cancelling or flagging a refund asks for a name.
      user: decision.pinned ? null : (user ?? null),
      store: storeBySlug(decision.slug),
      pinned: decision.pinned,
    },
  };
}

/** Where a login belongs after signing in. */
export function homeFor(role: Role): string {
  switch (role) {
    /*
     * STAFF is a leftover, not a destination. The shop floor signs in with
     * its shop's PIN and has no account at all, so a STAFF row that still
     * exists somewhere is somebody with nothing to open — sending them to
     * /kitchen would be sending them to a keypad they do not have the PIN
     * for. They fall through to /account with everybody else.
     */
    case "MANAGER":
    case "OWNER":
      return "/admin";
    default:
      return "/account";
  }
}
