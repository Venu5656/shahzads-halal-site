"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { hashPassword } from "@/lib/auth/password";
import { setKitchenPin } from "@/lib/auth/kitchen-pin";
import { revokeAllSessions } from "@/lib/auth/session";
import { endAllKitchenSessions } from "@/lib/auth/kitchen-session";
import { normalizePhone } from "@/lib/auth/phone";
import { requestMeta } from "@/lib/auth/request";
import { emailSchema, newPasswordSchema, field, fieldErrorsFrom } from "@/lib/auth/schemas";
import { isStoreSlug, storeBySlug } from "@/lib/stores";
import { creatableRoles, decidePeopleAction } from "@/lib/auth/people-policy";

/**
 * Making the manager accounts, and setting each shop's kitchen PIN.
 *
 * There was no way to do either. The seed makes one owner from environment
 * variables and the checkout makes customers; between them there was no
 * path at all to a manager, or to a shop floor that can open its own screen.
 * The alternative was handing somebody the production database URL and
 * talking them through a seed script, which is the one operation this
 * project has been most careful to avoid.
 *
 * The two halves are deliberately different shapes, because the two things
 * are not alike:
 *
 *   * **A manager is a person.** Their own address, their own password,
 *     their own account. They forget it through the ordinary
 *     forgot-password email, like anybody else — there is no admin button
 *     to set somebody else's password, because that is a second way in and
 *     the email flow already proves the inbox.
 *   * **A shop floor is a place.** One six-digit PIN per shop, tapped in
 *     before opening and logged off at close. No account, no address, no
 *     password. Changing the PIN is also how it is revoked, which is why
 *     there is no switch beside it.
 *
 * Every action re-derives the actor from the session. Nothing about who may
 * do what is taken from the form: a hidden `role` field saying OWNER is
 * exactly the request this screen should expect to receive one day.
 */

export type PeopleResult = { ok: true; notice?: string } | { ok: false; error: string };

type FormResult =
  | { ok: true; notice: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> };

const roleSchema = z.enum(["MANAGER"]);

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
});

/**
 * Create a manager.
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
    role: field(raw, "role") ?? "MANAGER",
  };

  const parsed = createSchema.safeParse({
    ...values,
    password: field(raw, "password") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFrom(parsed.error), values };
  }

  const { name, email, phone, password, role } = parsed.data;

  // The actual privilege check. A manager posting role=MANAGER lands here.
  if (!creatableRoles(actor.role).includes(role)) {
    return { ok: false, error: "You cannot create that kind of login.", values };
  }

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
        // A manager belongs to the business, not to one shop. Only the old
        // shop logins carried a slug, and there are no shop logins now.
        storeSlug: null,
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
      newValue: { role },
      ipHash: meta.ipHash,
    },
  });

  revalidatePath("/admin/people");
  return {
    ok: true,
    notice: `${name} can sign in at /login with that password and open the manager area.`,
  };
}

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

/**
 * Switch a manager's login off, or back on.
 *
 * The only revocation the back office has. A manager has no PIN to rotate
 * and can see takings, prices and refunds, so when one leaves there has to
 * be something that stops them — and deleting the row would take their
 * audit trail and the price changes they made with it.
 *
 * Owner-only, and never on your own account: both of those fall out of
 * decidePeopleAction rather than being re-checked here. Off means off at
 * once, because the sessions go with it.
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
