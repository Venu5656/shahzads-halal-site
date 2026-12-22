"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/dal";
import { sessionUserSelect } from "@/lib/auth/session";
import { createSession } from "@/lib/auth/session";
import { claimCartForUser, CART_COOKIE } from "@/lib/cart/cart";
import { guestDetailsSchema, resolveGuest, type GuestDetails } from "@/lib/auth/guest";
import {
  burnLoginCodes,
  checkLoginCode,
  codeAttemptKey,
  issueLoginCode,
  MAX_CODE_ATTEMPTS,
} from "@/lib/auth/login-codes";
import { decideLogin, lockoutMessage, LOGIN_WINDOW_MS } from "@/lib/auth/login-policy";
import { maskEmail } from "@/lib/auth/email-policy";
import { fieldErrorsFrom } from "@/lib/auth/schemas";
import { requestMeta } from "@/lib/auth/request";
import { settlePaidOrder } from "./settle";
import { createCheckoutSession } from "@/lib/payments/stripe";
import { secretKeyForStore } from "@/lib/payments/accounts";
import { clearCartFor, placeOrder } from "./place";

export type CheckoutState =
  | undefined
  | { ok: false; error: string; fieldErrors?: Record<string, string> }
  /**
   * These details belong to an account already, so a code has gone to the
   * address on that account. The form keeps everything the customer typed
   * and grows a six-digit box.
   */
  | { ok: false; step: "code"; maskedEmail: string; error?: string };

function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "http://localhost:3000";
}

/**
 * Pay.
 *
 * **A guest can buy food here.** It used to insist on an account, which in
 * practice meant inventing a password and going to find a verification email
 * before you could order a gyro — at a shop whose busiest hour is one in the
 * morning. Now the three things the kitchen needs are the account: a name to
 * call out, a number to ring, an address for the receipt.
 *
 * The order still belongs to a real user row, because `Order.userId` is not
 * nullable and because points have to accrue to somebody. The difference is
 * only that the row is made here, with no password and no proved address,
 * rather than demanded in advance.
 *
 * What is NOT allowed to happen: typing an email or a number that already
 * belongs to somebody and being handed their account. That account has an
 * order history and a points balance worth real money. So known details stop
 * the checkout and send a code to the address on file — which is also the
 * right experience for a returning customer, who is not shut out but asked
 * for six digits.
 *
 * Three ways out once an order exists, in order:
 *   - the order costs nothing, because points covered it → settled here
 *   - Stripe is configured → off to the hosted page
 *   - neither → the development path, which exists so the whole flow can be
 *     walked end to end before the account is open
 */
export async function payForOrder(_prev: CheckoutState, form: FormData): Promise<CheckoutState> {
  const useReward = form.get("useReward") === "on";
  const note = String(form.get("note") ?? "").trim().slice(0, 300) || null;

  let user = await getCurrentUser();

  if (!user) {
    const resolved = await signInGuest(form);
    if ("state" in resolved) return resolved.state;
    user = resolved.user;
  }

  const placed = await placeOrder(user, { useReward, note });
  if (!placed.ok) return { ok: false, error: placed.error };

  const { orderId, orderNumber, storeSlug, quote } = placed;
  const trackUrl = `/orders/${orderNumber}`;

  // ------------------------------------------------- paid for with points
  if (quote.totalCents === 0) {
    const cartKey = (await cookies()).get(CART_COOKIE)?.value ?? null;
    // Same settlement the webhook runs, so a reward-covered order and a
    // card-paid one cannot end up with different points.
    await settlePaidOrder({ orderId, cartKey });
    await clearCartFor(user.id, cartKey);
    redirect(`${trackUrl}?free=1`);
  }

  /* ------------------------------------------------------------- Stripe
   *
   * The key belongs to the shop, not to the site. Two owners share this
   * system, and charging New Brunswick's customer against the other
   * owner's account would put the money in the wrong bank — so a shop
   * with no key of its own takes no card payment at all rather than
   * falling back to somebody else's.
   */
  const secretKey = secretKeyForStore(storeSlug);
  if (secretKey) {
    const session = await createCheckoutSession({
      secretKey,
      orderId,
      orderNumber,
      amountCents: quote.totalCents,
      customerEmail: user.email,
      successUrl: `${siteUrl()}${trackUrl}?paid=1`,
      cancelUrl: `${siteUrl()}/cart?cancelled=1`,
    });

    if (!session.ok) {
      // The order exists but is unpaid. It expires on its own in half an hour,
      // so nothing has to be cleaned up here — and leaving it means a retry
      // does not build a second one.
      return { ok: false, error: session.error };
    }
    redirect(session.url);
  }

  // -------------------------------------------------------- no keys yet
  redirect(`${trackUrl}?awaiting_stripe=1`);
}

/**
 * Turn the details on the checkout form into a signed-in customer.
 *
 * Returns either the user to charge, or the state the form should render —
 * field errors, a lockout, or the code step.
 */
async function signInGuest(
  form: FormData,
): Promise<{ user: CurrentUser } | { state: CheckoutState }> {
  const parsed = guestDetailsSchema.safeParse({
    name: String(form.get("guestName") ?? ""),
    email: String(form.get("guestEmail") ?? ""),
    phone: String(form.get("guestPhone") ?? ""),
  });
  if (!parsed.success) {
    return {
      state: {
        ok: false,
        error: "Check your details below.",
        fieldErrors: fieldErrorsFrom(parsed.error),
      },
    };
  }

  const details: GuestDetails = parsed.data;
  const typedCode = String(form.get("code") ?? "").trim();
  const outcome = await resolveGuest(details);

  // --------------------------------------------- too many, too fast
  if (outcome.kind === "rate-limited") {
    const minutes = Math.max(1, Math.round(outcome.retryAfterSec / 60));
    return {
      state: {
        ok: false,
        error: `That's a lot of new accounts from one connection. Try again in ${minutes} minute${
          minutes === 1 ? "" : "s"
        }, or sign in if you've ordered before.`,
      },
    };
  }

  // ------------------------------------------------- nobody we know: go
  if (outcome.kind === "created") {
    return { user: await adopt(outcome.userId, { provedEmail: false }) };
  }

  // ------------------------------------------ somebody we know: prove it
  const masked = maskEmail(outcome.email);

  if (!typedCode) {
    const sent = await issueLoginCode({
      id: outcome.userId,
      name: outcome.name,
      email: outcome.email,
    });
    return {
      state: {
        ok: false,
        step: "code",
        maskedEmail: masked,
        error: sent.sent
          ? undefined
          : "We've already sent a code to that address. Give it a minute and check your inbox.",
      },
    };
  }

  // Guesses are counted against the same lockout that guards passwords, so
  // six digits cannot be ground through at a thousand tries a minute.
  const meta = await requestMeta();
  const since = new Date(Date.now() - LOGIN_WINDOW_MS);
  const key = codeAttemptKey(outcome.email);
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
  if (!allowed.ok) {
    return {
      state: {
        ok: false,
        step: "code",
        maskedEmail: masked,
        error: lockoutMessage(allowed.retryAfterSec),
      },
    };
  }

  const checked = await checkLoginCode(outcome.userId, typedCode);
  await prisma.loginAttempt.create({
    data: { identifier: key, ipHash: meta.ipHash, success: checked.ok },
  });

  if (!checked.ok) {
    // Enough wrong guesses and the live code is thrown away, so an attacker
    // cannot keep working on one that is still sitting in somebody's inbox.
    if (byAddress.length + 1 >= MAX_CODE_ATTEMPTS) await burnLoginCodes(outcome.userId);
    return {
      state: {
        ok: false,
        step: "code",
        maskedEmail: masked,
        error:
          checked.reason === "expired"
            ? "That code has expired. Clear the box and we'll send another."
            : "That code isn't right. Check the email again.",
      },
    };
  }

  return { user: await adopt(outcome.userId, { provedEmail: true }) };
}

/**
 * Sign this account in and bring the basket with it.
 *
 * The user is read back from the database rather than from the cookie we
 * have only just written: inside one server action the session cookie has
 * not been round-tripped through a browser yet, and the order about to be
 * placed needs the real row — its points balance decides what it costs.
 */
async function adopt(
  userId: string,
  options: { provedEmail: boolean } = { provedEmail: false },
): Promise<CurrentUser> {
  const row = await prisma.user.update({
    where: { id: userId },
    data: {
      lastLoginAt: new Date(),
      /*
       * Entering a code proves the address, because the code was only ever
       * sent to it. This is the only place a customer account becomes
       * verified, and it happens as a side effect of something they wanted
       * to do anyway rather than as an errand before they are allowed to
       * order. Never cleared here, only set.
       */
      ...(options.provedEmail ? { emailVerifiedAt: new Date() } : {}),
    },
    select: sessionUserSelect,
  });

  await createSession(userId);
  await claimCartForUser(userId);
  return row as CurrentUser;
}
