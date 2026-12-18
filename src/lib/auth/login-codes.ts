import "server-only";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { sendMail } from "@/lib/email/mailer";
import { loginCodeEmail } from "@/lib/email/templates";
import { hmac, safeEqualHex } from "./crypto";
import { decideSend, SEND_WINDOW_MS } from "./email-policy";
import { requestMeta } from "./request";

/**
 * Signing in with a code from your inbox, instead of a password.
 *
 * This is the ordinary way back into a customer account, not a fallback.
 * Almost nobody here has a password: accounts are made at the checkout from a
 * name, a mobile and an email, and asking somebody to invent a password
 * between choosing a gyro and paying for it is how a basket gets abandoned.
 * So the account exists, and the proof of owning it is that you can read the
 * email we send to it.
 *
 * Six digits, because it has to be read off a phone's notification bar and
 * typed with one thumb. Six digits is also only a million possibilities, so
 * every property below exists to make guessing useless rather than merely
 * unlikely:
 *
 *   * **Short-lived.** Ten minutes. A code is for the person sitting there
 *     waiting for it.
 *   * **Single use, decided by the database.** Spending is one conditional
 *     UPDATE, so two submissions of the same code cannot both win.
 *   * **One live code per account.** Asking for a new one retires the old,
 *     so a forwarded email stops working the moment its owner asks again.
 *   * **Keyed hash at rest, bound to the account.** A plain SHA-256 of six
 *     digits is reversible with a lookup table a laptop builds in a second;
 *     `hmac` needs AUTH_SECRET, which is not in the database. Mixing the
 *     user id in means one dump cannot be searched for a code at all.
 *   * **Guesses are counted.** Every wrong entry is a failed LoginAttempt,
 *     so the lockout that guards passwords guards this too.
 */

/** Ten minutes. Long enough for a slow inbox, short enough to be worthless later. */
export const LOGIN_CODE_TTL_MS = 10 * 60 * 1000;

/** Wrong guesses before this code is burned rather than merely refused. */
export const MAX_CODE_ATTEMPTS = 5;

/** The identifier failed code entries are counted against. */
export function codeAttemptKey(email: string): string {
  return `code:${email}`;
}

function newCode(): string {
  // randomInt, not Math.random: this is a credential.
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** The stored form. Worthless without AUTH_SECRET, and useless on another account. */
function codeHash(userId: string, code: string): string {
  return hmac("login-code", `${userId}\u0000${code}`);
}

export type IssueCodeResult =
  | { sent: true }
  | { sent: false; reason: "rate_limited"; retryAfterSec: number };

/**
 * Make a code, email it, and retire any earlier one.
 *
 * Callers must say the same thing whether this succeeded or was refused —
 * the screens above it never reveal whether an address has an account.
 */
export async function issueLoginCode(user: {
  id: string;
  name: string;
  email: string;
}): Promise<IssueCodeResult> {
  const meta = await requestMeta();
  const since = new Date(Date.now() - SEND_WINDOW_MS);

  const [samePurpose, toAddress, fromIp] = await Promise.all([
    prisma.emailToken.findMany({
      where: { email: user.email, purpose: "LOGIN_CODE", createdAt: { gte: since } },
      select: { createdAt: true },
    }),
    prisma.emailToken.findMany({
      where: { email: user.email, createdAt: { gte: since } },
      select: { createdAt: true },
    }),
    meta.ipHash
      ? prisma.emailToken.findMany({
          where: { ipHash: meta.ipHash, createdAt: { gte: since } },
          select: { createdAt: true },
        })
      : Promise.resolve([]),
  ]);

  const decision = decideSend(
    samePurpose.map((t) => t.createdAt),
    toAddress.map((t) => t.createdAt),
    fromIp.map((t) => t.createdAt),
  );
  if (!decision.ok) {
    return { sent: false, reason: "rate_limited", retryAfterSec: decision.retryAfterSec };
  }

  await prisma.emailToken.updateMany({
    where: { userId: user.id, purpose: "LOGIN_CODE", consumedAt: null },
    data: { consumedAt: new Date() },
  });

  const code = newCode();
  await prisma.emailToken.create({
    data: {
      tokenHash: codeHash(user.id, code),
      purpose: "LOGIN_CODE",
      userId: user.id,
      email: user.email,
      expiresAt: new Date(Date.now() + LOGIN_CODE_TTL_MS),
      ipHash: meta.ipHash,
    },
  });

  await sendMail(
    loginCodeEmail({
      to: user.email,
      name: user.name,
      code,
      minutes: Math.round(LOGIN_CODE_TTL_MS / 60_000),
    }),
  );
  return { sent: true };
}

export type CheckCodeResult = { ok: true } | { ok: false; reason: "invalid" | "expired" };

/**
 * Spend a code.
 *
 * Takes the user id as well as the digits, so the lookup is by the pair. A
 * code is only ever valid for the account it was sent to, which closes the
 * obvious attack: collect your own code, then try it against somebody else's
 * sign-in while it is still live.
 */
export async function checkLoginCode(userId: string, code: string): Promise<CheckCodeResult> {
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 6) return { ok: false, reason: "invalid" };

  const wanted = codeHash(userId, digits);
  const live = await prisma.emailToken.findFirst({
    where: { userId, purpose: "LOGIN_CODE", consumedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, tokenHash: true, expiresAt: true },
  });
  if (!live) return { ok: false, reason: "invalid" };
  if (live.expiresAt.getTime() <= Date.now()) return { ok: false, reason: "expired" };
  if (!safeEqualHex(live.tokenHash, wanted)) return { ok: false, reason: "invalid" };

  const spent = await prisma.emailToken.updateMany({
    where: { id: live.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  // A second submission of the same code lost the race. Treat it as spent
  // rather than wrong: the customer did nothing incorrect.
  if (spent.count !== 1) return { ok: false, reason: "expired" };

  return { ok: true };
}

/** Burn whatever code is live, after too many wrong guesses. */
export async function burnLoginCodes(userId: string): Promise<void> {
  await prisma.emailToken.updateMany({
    where: { userId, purpose: "LOGIN_CODE", consumedAt: null },
    data: { consumedAt: new Date() },
  });
}
