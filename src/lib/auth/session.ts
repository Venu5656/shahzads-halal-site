import "server-only";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { randomToken, sha256 } from "./crypto";
import { SESSION_COOKIE, SESSION_TTL_MS, sessionCookieOptions } from "./cookies";
import { requestMeta } from "./request";

/**
 * Database sessions. The cookie holds a random token; the database holds only
 * its SHA-256. Signing out deletes the row, so a stolen cookie dies the moment
 * its owner signs out — something a stateless JWT cannot do.
 */

export const sessionUserSelect = {
  id: true,
  name: true,
  phone: true,
  email: true,
  emailVerifiedAt: true,
  pendingEmail: true,
  role: true,
  /// The permission boundary for a STAFF login — see requireKitchen in dal.ts.
  /// Carried on the session user so the gate never has to re-query for it.
  storeSlug: true,
  /// Switched-off logins. Carried here so every request that resolves a
  /// session re-checks it — see validateSessionToken.
  disabledAt: true,
  pointsBalance: true,
  createdAt: true,
} as const;

export async function createSession(userId: string): Promise<void> {
  const token = randomToken();
  const meta = await requestMeta();
  await prisma.session.create({
    data: {
      id: sha256(token),
      userId,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      userAgent: meta.userAgent,
      ipHash: meta.ipHash,
    },
  });
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions);
}

/** Resolves a cookie token to its user, sliding the expiry forward when half spent. */
export async function validateSessionToken(token: string) {
  if (token.length > 128) return null;
  const id = sha256(token);
  const session = await prisma.session.findUnique({
    where: { id },
    include: { user: { select: sessionUserSelect } },
  });
  if (!session) return null;

  /*
   * A login switched off in the back office stops working HERE, on the very
   * next request, not at the next sign-in.
   *
   * There is no screen that sets this today — the owner is the only
   * back-office account, so there is nobody to switch off. The column and
   * this check stay because they are the break-glass: setting disabledAt
   * directly ends every session that account holds on the next request,
   * which is what you want on the day an account has to be stopped and
   * there is no time to ship a button.
   */
  if (session.user.disabledAt) {
    await prisma.session.deleteMany({ where: { id } });
    return null;
  }

  const now = Date.now();
  if (session.expiresAt.getTime() <= now) {
    await prisma.session.deleteMany({ where: { id } });
    return null;
  }
  if (session.expiresAt.getTime() - now < SESSION_TTL_MS / 2) {
    await prisma.session.update({
      where: { id },
      data: { expiresAt: new Date(now + SESSION_TTL_MS) },
    });
  }
  return { sessionId: id, user: session.user };
}

/** Sign out this device. */
export async function endCurrentSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { id: sha256(token) } });
  jar.delete({ name: SESSION_COOKIE, path: "/" });
}

/**
 * Revokes every session row for a user, without touching this request's
 * cookie. Safe to call while rendering a page: Next.js only allows cookies to
 * be written from a server action or route handler, and the leftover cookie is
 * harmless — it now points at a session row that no longer exists, so the very
 * next request treats it as signed out.
 */
export async function revokeAllSessions(userId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
}

/** Sign out every device, this one included. Server actions only. */
export async function endAllSessions(userId: string): Promise<void> {
  await revokeAllSessions(userId);
  (await cookies()).delete({ name: SESSION_COOKIE, path: "/" });
}
