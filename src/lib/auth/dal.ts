import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { storeBySlug, type Store } from "@/lib/stores";
import { decideKitchenAccess } from "./kitchen-policy";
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

/** Who may see an order queue at all. */
export const KITCHEN_ROLES: Role[] = ["STAFF", "MANAGER", "OWNER"];

export type KitchenAccess = {
  user: CurrentUser;
  /** The shop whose orders this request may touch. */
  store: Store;
  /** True when the login itself fixes the shop and no URL can change it. */
  pinned: boolean;
};

/**
 * The kitchen screen's gate: who is asking, and which shop they may act on.
 *
 * `User.storeSlug` is the boundary, and it is read from the database on every
 * request. Not from the URL, not from a cookie, not from anything the browser
 * can set — a shared shop login is exactly the credential somebody will try to
 * widen, and the only defence that holds is never trusting the request to say
 * which shop it is for.
 *
 * A mismatch gets `notFound()`, not a redirect to the right shop. A silent
 * correction would hide both an honest bug and a deliberate probe; a 404 is
 * noticed.
 */
export async function requireKitchen(
  requestedSlug: string | null | undefined,
  returnTo = "/kitchen",
): Promise<KitchenAccess> {
  const user = await requireUser(returnTo);
  const decision = decideKitchenAccess(user.role, user.storeSlug, requestedSlug);
  if (!decision.allowed) notFound();
  return { user, store: storeBySlug(decision.slug), pinned: decision.pinned };
}

/** Where a login belongs after signing in. */
export function homeFor(role: Role): string {
  switch (role) {
    case "STAFF":
      return "/kitchen";
    case "MANAGER":
    case "OWNER":
      return "/admin";
    default:
      return "/account";
  }
}
