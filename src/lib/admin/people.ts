"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { hashPassword } from "@/lib/auth/password";
import { normalizePhone } from "@/lib/auth/phone";
import { requestMeta } from "@/lib/auth/request";
import { revokeAllSessions } from "@/lib/auth/session";
import { emailSchema, newPasswordSchema, field, fieldErrorsFrom } from "@/lib/auth/schemas";
import { isStoreSlug, storeBySlug } from "@/lib/stores";
import {
  creatableRoles,
  decidePeopleAction,
  storeSlugProblem,
} from "@/lib/auth/people-policy";

/**
 * Making the logins the shop actually runs on.
 *
 * There was no way to do this. The seed makes one owner from environment
 * variables, `scripts/dev-data.ts` makes shop logins with @example.test
 * addresses and a password written into the file, and the checkout makes
 * customers. Between those three there was no path at all to a manager or a
 * working shop login in production — so on the first night in New Brunswick
 * the orders would have arrived and nobody could have opened the screen that
 * shows them. The alternative was handing somebody the production database
 * URL and talking them through a seed script, which is the one operation
 * this project has been most careful to avoid.
 *
 * Every action re-derives the actor from the session and re-reads the target
 * from the database. Nothing about who may do what is taken from the form:
 * a hidden `role` field saying OWNER is exactly the request this screen
 * should expect to receive one day.
 */

export type PeopleResult = { ok: true; notice?: string } | { ok: false; error: string };

type FormResult =
  | { ok: true; notice: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> };

const roleSchema = z.enum(["MANAGER", "STAFF"]);

const createSchema = z.object({
  name: z
    .string({ error: "Give this login a name." })
    .trim()
    .min(1, "Give this login a name.")
    .max(80, "That name is too long."),
  email: emailSchema,
  phone: z
    .string({ error: "Enter a phone number." })
    .trim()
    .min(1, "Enter a phone number.")
    .transform((value, ctx) => {
      const e164 = normalizePhone(value);
      if (!e164) {
        ctx.addIssue({ code: "custom", message: "Enter a valid US phone number." });
        return z.NEVER;
      }
      return e164;
    }),
  password: newPasswordSchema,
  role: roleSchema,
  storeSlug: z.string().trim(),
});

/**
 * Create a manager, or a shop login.
 *
 * The address is marked proved on creation. There is nobody to click a link
 * in a shop's inbox — a shared tablet login's address is the shop's own —
 * and an unproved account cannot sign in at all, so an invitation flow here
 * would produce a login that does not work and nothing to explain why. The
 * person creating it is already the owner or a manager, sitting in the back
 * office, which is a stronger proof of intent than an emailed link.
 */
export async function createLogin(_prev: unknown, raw: FormData): Promise<FormResult> {
  const actor = await requireRole(BACK_OFFICE_ROLES, "/admin/people");

  const values = {
    name: field(raw, "name") ?? "",
    email: field(raw, "email") ?? "",
    phone: field(raw, "phone") ?? "",
    role: field(raw, "role") ?? "STAFF",
    storeSlug: field(raw, "storeSlug") ?? "",
  };

  const parsed = createSchema.safeParse({
    ...values,
    password: field(raw, "password") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFrom(parsed.error), values };
  }

  const { name, email, phone, password, role } = parsed.data;
  const storeSlug = parsed.data.storeSlug || null;

  // The actual privilege check. A manager posting role=MANAGER lands here.
  if (!creatableRoles(actor.role).includes(role)) {
    return { ok: false, error: "You cannot create that kind of login.", values };
  }

  if (storeSlug !== null && !isStoreSlug(storeSlug)) {
    return { ok: false, error: "That is not one of the shops.", values };
  }
  const slugProblem = storeSlugProblem(role, storeSlug);
  if (slugProblem) return { ok: false, fieldErrors: { storeSlug: slugProblem }, values };

  /*
   * Checked before writing so the person gets a sentence about which field
   * clashed, rather than a unique-constraint error. The race is still
   * handled below — two owners creating the same address in the same second
   * is unlikely, but "unlikely" is not a plan.
   */
  const clash = await prisma.user.findFirst({
    where: { OR: [{ email }, { phone }] },
    select: { email: true, phone: true },
  });
  if (clash) {
    return {
      ok: false,
      fieldErrors:
        clash.email === email
          ? { email: "An account already uses that address." }
          : { phone: "An account already uses that number." },
      values,
    };
  }

  const meta = await requestMeta();
  const passwordHash = await hashPassword(password);

  let created: { id: string };
  try {
    created = await prisma.user.create({
      data: {
        name,
        email,
        phone,
        passwordHash,
        // See the note above: proved because the person creating it is the
        // proof, and an unproved login cannot sign in.
        emailVerifiedAt: new Date(),
        role,
        storeSlug,
      },
      select: { id: true },
    });
  } catch {
    // The unique constraint, almost certainly — see the race above.
    return { ok: false, error: "An account already uses that address or number.", values };
  }

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "people.create",
      entityType: "User",
      entityId: created.id,
      // No password material, and no address: the audit log answers "who made
      // this login", not "what is their email". The row itself holds that.
      newValue: { role, storeSlug },
      ipHash: meta.ipHash,
    },
  });

  revalidatePath("/admin/people");
  return {
    ok: true,
    notice:
      role === "STAFF"
        ? `${name} can sign in at /login with a password, and will land on ${
            storeSlug ? storeBySlug(storeSlug).name : "the kitchen screen"
          }'s orders.`
        : `${name} can sign in at /login with a password and open the manager area.`,
  };
}

/**
 * Give a login a new password.
 *
 * For the case this screen exists for: a shared shop password that has been
 * seen by somebody who no longer works here. Every session on that login is
 * revoked at the same time, because changing the password while the old
 * tablet stays signed in changes nothing at all.
 */
export async function resetLoginPassword(_prev: unknown, raw: FormData): Promise<PeopleResult> {
  const actor = await requireRole(BACK_OFFICE_ROLES, "/admin/people");
  const userId = String(raw.get("userId") ?? "");
  const password = field(raw, "password") ?? "";

  const parsed = newPasswordSchema.safeParse(password);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Choose a longer password." };
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true },
  });
  if (!target) return { ok: false, error: "That login no longer exists." };

  const decision = decidePeopleAction(actor, target, "reset-password");
  if (!decision.allowed) return { ok: false, error: decision.reason };

  const meta = await requestMeta();
  await prisma.user.update({
    where: { id: target.id },
    data: { passwordHash: await hashPassword(parsed.data) },
  });
  // Deliberately after the password is changed: if this throws, the password
  // is already the new one and the worst case is a session that outlives it
  // by a request, rather than an unchanged password nobody knows about.
  await revokeAllSessions(target.id);

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "people.reset-password",
      entityType: "User",
      entityId: target.id,
      ipHash: meta.ipHash,
    },
  });

  revalidatePath("/admin/people");
  return {
    ok: true,
    notice: `${target.name}'s password is changed, and every device on it is signed out.`,
  };
}

/**
 * Switch a login off, or back on.
 *
 * Off means off everywhere at once: the sessions go, so a tablet already
 * open on the counter is signed out on its next request rather than carrying
 * on until somebody notices. The row stays, with its orders and its audit
 * trail intact.
 */
export async function setLoginDisabled(_prev: unknown, raw: FormData): Promise<PeopleResult> {
  const actor = await requireRole(BACK_OFFICE_ROLES, "/admin/people");
  const userId = String(raw.get("userId") ?? "");
  const disable = raw.get("disable") === "1";

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true, disabledAt: true },
  });
  if (!target) return { ok: false, error: "That login no longer exists." };

  const decision = decidePeopleAction(actor, target, disable ? "disable" : "enable");
  if (!decision.allowed) return { ok: false, error: decision.reason };

  const meta = await requestMeta();
  await prisma.user.update({
    where: { id: target.id },
    data: { disabledAt: disable ? new Date() : null },
  });
  if (disable) await revokeAllSessions(target.id);

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: disable ? "people.disable" : "people.enable",
      entityType: "User",
      entityId: target.id,
      oldValue: { disabledAt: target.disabledAt?.toISOString() ?? null },
      ipHash: meta.ipHash,
    },
  });

  revalidatePath("/admin/people");
  return {
    ok: true,
    notice: disable
      ? `${target.name} is switched off and signed out everywhere.`
      : `${target.name} can sign in again.`,
  };
}
