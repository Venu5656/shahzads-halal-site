import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { emailSchema } from "./schemas";
import { normalizePhone } from "./phone";
import { decideGuestSignup, GUEST_WINDOW_MS } from "./login-policy";
import { requestMeta } from "./request";

/**
 * Taking an order from somebody who has never signed in.
 *
 * The checkout used to demand an account, which meant inventing a password
 * and finding a verification email before you could buy a gyro. For a shop
 * whose busiest hour is one in the morning that is not a security measure,
 * it is a closed door. So a guest gives the three things the kitchen
 * actually needs — a name to call out, a number to ring, an address for the
 * receipt — and that is the account.
 *
 * **The one rule that matters: an address or number we already know never
 * signs anybody in by itself.**
 *
 * Typing a stranger's email must not hand over their order history or their
 * points, and points are real money here. So:
 *
 *   * nothing on file  →  make the account, sign them in, carry on. There is
 *     nothing to steal from an account that did not exist a second ago.
 *   * something on file →  stop and email a code to the address ON THE
 *     ACCOUNT, never to whatever was typed. Only the owner of that inbox can
 *     continue. This is also exactly what a returning customer should get:
 *     they are not shut out, they are asked to collect six digits.
 *
 * Matching on either field is deliberate. Shops ring people, and a number
 * already attached to an account is as much an identity as the address is.
 */

export const guestDetailsSchema = z.object({
  name: z
    .string({ error: "Tell us your name." })
    .trim()
    .min(1, "Tell us your name.")
    .max(80, "That name is too long.")
    // Nothing clever — this is read aloud across a counter, not parsed.
    .refine((v) => /\p{L}/u.test(v), "Tell us your name."),
  email: emailSchema,
  phone: z
    .string({ error: "Enter a mobile number." })
    .trim()
    .min(1, "Enter a mobile number.")
    .transform((value, ctx) => {
      const e164 = normalizePhone(value);
      if (!e164) {
        ctx.addIssue({ code: "custom", message: "Enter a valid US mobile number." });
        return z.NEVER;
      }
      return e164;
    }),
});

export type GuestDetails = z.infer<typeof guestDetailsSchema>;

/** The identifier guest signups are counted against in LoginAttempt. */
export const GUEST_SIGNUP_KEY = "guest-signup";

export type GuestOutcome =
  /** Brand new. Signed in, nothing to prove. */
  | { kind: "created"; userId: string }
  /**
   * These details belong to an account already. Nobody is signed in; the
   * caller emails a code to `email` — the account's, not the typed one.
   */
  | { kind: "known"; userId: string; name: string; email: string }
  /** Too many new accounts from this address in the last hour. */
  | { kind: "rate-limited"; retryAfterSec: number };

/**
 * Find the account these details belong to, or make one.
 *
 * Never creates a session and never returns anything a caller could use to
 * impersonate somebody: "known" carries the account's own address so a code
 * can be sent to it, and that address is only ever shown back masked.
 */
export async function resolveGuest(details: GuestDetails): Promise<GuestOutcome> {
  const existing = await prisma.user.findFirst({
    where: { OR: [{ email: details.email }, { phone: details.phone }] },
    select: { id: true, name: true, email: true },
  });

  if (existing) {
    return { kind: "known", userId: existing.id, name: existing.name, email: existing.email };
  }

  /*
   * A guest account: no password, no proved address.
   *
   * `emailVerifiedAt` stays null, which is honest — nobody has shown they
   * can read that inbox. It is also what forces the code the next time they
   * come back, and entering that code is what finally sets it.
   *
   * The race here is two tabs, or a double submit, both finding nothing and
   * both creating. The unique indexes on email and phone decide it; the
   * loser re-reads the winner's row.
   */
  /*
   * Rationed per address before anything is written.
   *
   * This is the only public endpoint on the site that creates a `User`, and
   * it cannot be put behind a challenge without defeating its purpose. A
   * household ordering dinner never comes near the limit; a script filling
   * the table with rows hits it on the seventh try.
   *
   * Counted in `LoginAttempt`, which is already the log of "someone tried
   * to get a session from this address" — and that is exactly what a guest
   * checkout is.
   */
  const meta = await requestMeta();
  if (meta.ipHash) {
    const recent = await prisma.loginAttempt.findMany({
      where: {
        identifier: GUEST_SIGNUP_KEY,
        ipHash: meta.ipHash,
        createdAt: { gte: new Date(Date.now() - GUEST_WINDOW_MS) },
      },
      select: { createdAt: true },
    });
    const decision = decideGuestSignup(recent.map((r) => r.createdAt));
    if (!decision.ok) {
      return { kind: "rate-limited", retryAfterSec: decision.retryAfterSec };
    }
  }

  try {
    const made = await prisma.user.create({
      data: {
        name: details.name,
        email: details.email,
        phone: details.phone,
        role: "CUSTOMER",
      },
      select: { id: true },
    });
    // Recorded only once the row exists, so a refused create does not count
    // against somebody whose email simply collided.
    await prisma.loginAttempt.create({
      data: { identifier: GUEST_SIGNUP_KEY, ipHash: meta.ipHash, success: true },
    });
    return { kind: "created", userId: made.id };
  } catch {
    const raced = await prisma.user.findFirst({
      where: { OR: [{ email: details.email }, { phone: details.phone }] },
      select: { id: true, name: true, email: true },
    });
    if (!raced) throw new Error("Could not create the account.");
    return { kind: "known", userId: raced.id, name: raced.name, email: raced.email };
  }
}
