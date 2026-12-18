import "server-only";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole, type CurrentUser } from "@/lib/auth/dal";
import { creatableRoles } from "@/lib/auth/people-policy";

/**
 * Reading the list of logins.
 *
 * Deliberately NOT in people.ts. Every export of a `"use server"` file is a
 * public POST endpoint, so a reader living there that took the actor's role
 * as an argument would be an unauthenticated way to list every manager
 * account in the business by passing "OWNER" to it. It derives the actor
 * from the session instead, in a file that cannot be called from a browser
 * at all.
 */

export type LoginRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: "STAFF" | "MANAGER" | "OWNER";
  storeSlug: string | null;
  disabledAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
};

export async function loadPeople(): Promise<{ actor: CurrentUser; logins: LoginRow[] }> {
  const actor = await requireRole(BACK_OFFICE_ROLES, "/admin/people");

  const logins = await prisma.user.findMany({
    /*
     * An owner sees managers. A manager sees nothing here — they set
     * kitchen PINs on this page, not accounts. The same set the screen is
     * allowed to act on, so nothing is listed with buttons that would
     * refuse, and customers, all several thousand of them, are never in
     * here.
     */
    where: { role: { in: creatableRoles(actor.role) } },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      storeSlug: true,
      disabledAt: true,
      lastLoginAt: true,
      createdAt: true,
    },
    // In the order they were made. Sorted by role as well, for the day a
    // second kind of back-office account exists; descending because the
    // Role enum runs CUSTOMER → STAFF → MANAGER → OWNER and Postgres sorts
    // it in that declared order.
    orderBy: [{ role: "desc" }, { createdAt: "asc" }],
  });

  return { actor, logins: logins as LoginRow[] };
}
