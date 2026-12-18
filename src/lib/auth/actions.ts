"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "./dal";
import { issueEmailToken, spendEmailToken } from "./email-tokens";
import {
  burnLoginCodes,
  checkLoginCode,
  codeAttemptKey,
  issueLoginCode,
  MAX_CODE_ATTEMPTS,
} from "./login-codes";
import { cooldownMessage, maskEmail } from "./email-policy";
import { decideLogin, lockoutMessage } from "./login-policy";
import { decoyVerify, hashPassword, needsRehash, verifyPassword } from "./password";
import { claimCartForUser } from "@/lib/cart/cart";
import { homeFor } from "./dal";
import { safeNextPath } from "./redirect";
import { requestMeta } from "./request";
import {
  emailOnlySchema,
  field,
  fieldErrorsFrom,
  loginSchema,
  resetPasswordSchema,
  type FormState,
} from "./schemas";
import { createSession, endAllSessions, endCurrentSession } from "./session";

/**
 * Log in, log out, and the two emailed journeys: proving an address and
 * resetting a forgotten password.
 *
 * There is no sign-up action any more. The site takes no orders, so a customer
 * has nothing to have an account for, and a public form that creates one is a
 * pile of other people's names and phone numbers kept for no reason. Accounts
 * now exist only for the shop: the first is made by the database seed, and the
 * rest will be made by invitation.
 *
 * The verification machinery stays, and is still the gate on logging in. An
 * account whose address has never been proved cannot sign in, which is what
 * stops an invitation sent to a mistyped address from becoming a live login.
 *
 * Every server action here is a public POST endpoint, so each validates its own
 * input with Zod and re-derives the user from the session.
 */

const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/** Deliberately identical whether the account is unknown or the password is wrong. */
const BAD_CREDENTIALS = "That email or number and password don't match.";

// ------------------------------------------------------------------- log in

export async function login(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { identifier: field(form, "identifier") ?? "" };
  const parsed = loginSchema.safeParse({
    identifier: values.identifier,
    password: field(form, "password") ?? "",
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };

  const { identifier, password } = parsed.data;
  const meta = await requestMeta();
  const since = new Date(Date.now() - LOGIN_WINDOW_MS);

  const [identifierFailures, ipFailures] = await Promise.all([
    prisma.loginAttempt.findMany({
      where: { identifier: identifier.value, success: false, createdAt: { gte: since } },
      select: { createdAt: true },
    }),
    meta.ipHash
      ? prisma.loginAttempt.findMany({
          where: { ipHash: meta.ipHash, success: false, createdAt: { gte: since } },
          select: { createdAt: true },
        })
      : Promise.resolve([]),
  ]);

  const decision = decideLogin(
    identifierFailures.map((a) => a.createdAt),
    ipFailures.map((a) => a.createdAt),
  );
  if (!decision.ok) return { error: lockoutMessage(decision.retryAfterSec), values };

  const user = await prisma.user.findUnique({
    where:
      identifier.kind === "email" ? { email: identifier.value } : { phone: identifier.value },
    select: {
      id: true,
      name: true,
      email: true,
      passwordHash: true,
      emailVerifiedAt: true,
      disabledAt: true,
      // Decides where they land after signing in — see homeFor.
      role: true,
    },
  });

  // An unknown account still costs a full scrypt, so response time gives away
  // nothing about who has one.
  const ok = user?.passwordHash
    ? await verifyPassword(password, user.passwordHash)
    : await decoyVerify(password);

  await prisma.loginAttempt.create({
    data: { identifier: identifier.value, ipHash: meta.ipHash, success: ok },
  });

  if (!ok || !user) {
    // An invited manager who has not set a password yet cannot log in, and
    // must not be told that a half-made account exists.
    return { error: BAD_CREDENTIALS, values };
  }

  /*
   * A login the back office has switched off.
   *
   * Checked here, AFTER the password has been verified and the attempt
   * recorded, rather than up with the lookup: refusing early would make this
   * endpoint answer "that password is right but the account is off", which
   * tells a stranger holding a leaked shop password that they have the right
   * password. Same sentence as a wrong one, for the same reason the unknown
   * account gets it.
   */
  if (user.disabledAt) return { error: BAD_CREDENTIALS, values };

  // The password was right, so we may talk about this account: sending them
  // somewhere useful is not a leak, it is the point of verification. No new
  // link is issued here — the one from signup is probably still good, and the
  // page carries a resend button that reports its own cooldown honestly.
  if (!user.emailVerifiedAt) {
    redirect(`/check-email?to=${encodeURIComponent(user.email)}&for=verify&again=1`);
  }

  // Upgrade hashes written with older parameters, now that we have the password.
  await prisma.user.update({
    where: { id: user.id },
    data: {
      lastLoginAt: new Date(),
      ...(needsRehash(user.passwordHash!) ? { passwordHash: await hashPassword(password) } : {}),
    },
  });
  await createSession(user.id);
  // Whatever they put in the basket as a guest comes with them. A basket that
  // evaporated at the login screen would work against the one thing an account
  // is for here — turning a walk-in into a known customer.
  await claimCartForUser(user.id);
  // The fallback depends on who just signed in — see homeFor. An explicit
  // `next` still wins, so somebody sent a deep link still lands on it.
  // Nobody arrives here for the kitchen: that screen takes a PIN, not a
  // password, and has no account behind it.
  redirect(safeNextPath(field(form, "next"), homeFor(user.role)));
}

// --------------------------------------------- signing in with a code

/**
 * The code journey, for the people who have no password — which is most of
 * them.
 *
 * Accounts are made at the checkout from a name, a mobile and an email, so
 * there is nothing to type the next time somebody comes back. They give the
 * address, we email six digits, they type them in. A password is still
 * accepted for the shop's own logins, where one exists.
 *
 * Both actions below answer an unknown address exactly as they answer a
 * known one. "No account with that email" is a free membership check for
 * anybody who wants to know whether a given person eats here.
 */

const CODE_SENT = "If that address has an account, a code is on its way to it.";

export async function sendLoginCode(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { email: field(form, "email") ?? "" };
  const parsed = emailOnlySchema.safeParse({ email: values.email });
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };

  const { email } = parsed.data;
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, disabledAt: true },
  });

  // The send is rate-limited inside issueLoginCode, and a refusal reads the
  // same as a success here for the same reason an unknown address does. A
  // login the back office has switched off is treated as the unknown address
  // it now effectively is — no code is sent, and the sentence is the same.
  if (user && !user.disabledAt) await issueLoginCode(user);

  return { notice: CODE_SENT, values: { ...values, sent: "1" } };
}

export async function loginWithCode(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { email: field(form, "email") ?? "", sent: "1" };
  const parsed = emailOnlySchema.safeParse({ email: values.email });
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };

  const code = (field(form, "code") ?? "").replace(/\D/g, "");
  if (code.length !== 6) {
    return { fieldErrors: { code: "Enter the six digits we emailed you." }, values };
  }

  const { email } = parsed.data;
  const meta = await requestMeta();
  const since = new Date(Date.now() - LOGIN_WINDOW_MS);
  const key = codeAttemptKey(email);

  const [byAddress, byIp] = await Promise.all([
    prisma.loginAttempt.findMany({
      where: { identifier: key, success: false, createdAt: { gte: since } },
      select: { createdAt: true },
    }),
    meta.ipHash
      ? prisma.loginAttempt.findMany({
          where: { ipHash: meta.ipHash, success: false, createdAt: { gte: since } },
          select: { createdAt: true },
        })
      : Promise.resolve([]),
  ]);

  const allowed = decideLogin(
    byAddress.map((a) => a.createdAt),
    byIp.map((a) => a.createdAt),
  );
  if (!allowed.ok) return { error: lockoutMessage(allowed.retryAfterSec), values };

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true, disabledAt: true },
  });

  // An unknown address still records a failure, so the lockout cannot be
  // used to work out which addresses exist by watching how fast it trips.
  const checked = user
    ? await checkLoginCode(user.id, code)
    : ({ ok: false, reason: "invalid" } as const);

  await prisma.loginAttempt.create({
    data: { identifier: key, ipHash: meta.ipHash, success: checked.ok },
  });

  if (!checked.ok || !user) {
    if (user && byAddress.length + 1 >= MAX_CODE_ATTEMPTS) await burnLoginCodes(user.id);
    return {
      error:
        checked.ok || checked.reason === "expired"
          ? "That code has expired. Ask for another."
          : "That code isn't right.",
      values,
    };
  }

  /*
   * A switched-off login, after a code that checked out.
   *
   * Told plainly, unlike the password path: holding a working code proves
   * this inbox, so there is nothing left to withhold, and "that code isn't
   * right" would send somebody round the resend loop for an account that is
   * never going to open. No code should have been issued for it at all —
   * this is the one already in the inbox when the switch was thrown.
   */
  if (user.disabledAt) {
    return { error: "That login has been switched off. Ask the manager.", values };
  }

  // Reading the code proves the address, which is the only proof this
  // account ever needed. A guest account becomes a verified one here.
  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date(), emailVerifiedAt: new Date() },
  });
  await createSession(user.id);
  await claimCartForUser(user.id);
  redirect(safeNextPath(field(form, "next"), homeFor(user.role)));
}

// ------------------------------------------------------- proving an address

export async function resendVerification(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = emailOnlySchema.safeParse({ email: field(form, "email") ?? "" });
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) };

  const { email } = parsed.data;
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, emailVerifiedAt: true },
  });

  if (user && !user.emailVerifiedAt) {
    const result = await issueEmailToken({
      userId: user.id,
      name: user.name,
      email,
      purpose: "VERIFY_EMAIL",
    });
    if (!result.sent) return { error: cooldownMessage(result.retryAfterSec) };
  }

  return { notice: `Sent. Check ${maskEmail(email)} for the link.` };
}

// ---------------------------------------------------- forgotten passwords

export async function requestPasswordReset(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const values = { email: field(form, "email") ?? "" };
  const parsed = emailOnlySchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };

  const { email } = parsed.data;
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, emailVerifiedAt: true },
  });

  if (user) {
    // An unverified account gets a verification link instead: letting someone
    // set a password on an address they have never proved would make the
    // verification step pointless.
    await issueEmailToken({
      userId: user.id,
      name: user.name,
      email,
      purpose: user.emailVerifiedAt ? "RESET_PASSWORD" : "VERIFY_EMAIL",
    });
  }

  redirect(`/check-email?to=${encodeURIComponent(email)}&for=reset`);
}

export async function resetPassword(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = resetPasswordSchema.safeParse({
    token: field(form, "token") ?? "",
    newPassword: field(form, "newPassword") ?? "",
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) };

  const { token, newPassword } = parsed.data;
  const spent = await spendEmailToken(token, "RESET_PASSWORD");
  if (!spent.ok) {
    return {
      error:
        spent.reason === "expired"
          ? "That link has expired or was already used. Ask for a new one."
          : "That link isn't valid. Ask for a new one.",
    };
  }

  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id: spent.userId },
    data: {
      passwordHash,
      // Proving control of the inbox proves the address; an account that reset
      // its password has demonstrably received mail there.
      emailVerifiedAt: new Date(),
    },
  });

  // Whoever knew the old password is signed out everywhere. If the reset was
  // prompted by someone else being in the account, this is what evicts them.
  await endAllSessions(spent.userId);
  // Any other reset link still in flight dies with it.
  await prisma.emailToken.updateMany({
    where: { userId: spent.userId, purpose: "RESET_PASSWORD", consumedAt: null },
    data: { consumedAt: new Date() },
  });

  redirect("/login?reset=1");
}

// ------------------------------------------------------------------ log out

export async function logout(): Promise<void> {
  await endCurrentSession();
  redirect("/");
}

export async function logoutEverywhere(): Promise<void> {
  const user = await getCurrentUser();
  if (user) await endAllSessions(user.id);
  else await endCurrentSession();
  redirect("/login?signedOut=all");
}
