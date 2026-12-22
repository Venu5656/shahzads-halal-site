import { isStoreSlug, storeBySlug, type StripeAccount } from "@/lib/stores";

/**
 * Which Stripe account a shop's money goes into, and the key that reaches it.
 *
 * Two businesses share this site. New Brunswick belongs to one owner;
 * Sayreville and Paterson to the other. The single global STRIPE_SECRET_KEY
 * this replaced would have paid every shop's takings into whichever account
 * happened to be configured — a mistake nobody notices on launch night and
 * everybody notices at the end of the month.
 *
 * **It fails closed.** A shop whose key is missing cannot take payment at
 * all; it never falls back to the other account. A checkout that quietly
 * works but banks into the wrong business is worse in every way than a
 * checkout that refuses, because the refusal is noticed in minutes and the
 * misdirected money is noticed in weeks.
 *
 * The key names are derived rather than listed, so switching the second
 * owner on is two environment variables and a flag, with nothing to edit
 * here.
 */

/** STRIPE_SECRET_KEY_OWNER_A, from "owner-a". */
export function secretKeyVar(account: StripeAccount): string {
  return `STRIPE_SECRET_KEY_${account.replace(/-/g, "_").toUpperCase()}`;
}

/** STRIPE_WEBHOOK_SECRET_OWNER_A, from "owner-a". */
export function webhookSecretVar(account: StripeAccount): string {
  return `STRIPE_WEBHOOK_SECRET_${account.replace(/-/g, "_").toUpperCase()}`;
}

export function isStripeAccount(value: string): value is StripeAccount {
  return value === "owner-a" || value === "owner-b";
}

/**
 * Which account owns this shop's takings, or null if the slug is not a shop.
 *
 * Takes a plain string, and refuses anything it does not recognise. The
 * obvious implementation reaches for storeBySlug — but that falls back to
 * New Brunswick for an unknown slug, which is the right behaviour when it
 * is deciding which menu to draw and a disastrous one here: a typo would
 * quietly pay another shop's money into the first owner's account.
 */
export function accountForStore(slug: string): StripeAccount | null {
  return isStoreSlug(slug) ? storeBySlug(slug).stripeAccount : null;
}

/**
 * The secret key for this shop's account, or null when there isn't one.
 *
 * Null is the ordinary state for a shop that has not been switched on, and
 * for the whole system before the owner has handed over a key — so callers
 * treat it as "we cannot charge here" rather than as an error.
 *
 * The `sk_` check is not decoration: a half-filled variable, an empty
 * string, or a publishable key pasted into the wrong box all reach this
 * point looking plausible, and all of them fail at Stripe with a message
 * the customer should never see.
 */
export function secretKeyForStore(slug: string): string | null {
  const account = accountForStore(slug);
  if (!account) return null;
  const key = process.env[secretKeyVar(account)];
  return key && key.startsWith("sk_") ? key : null;
}

/** The signing secret for one account's webhook endpoint. */
export function webhookSecretForAccount(account: StripeAccount): string | null {
  const secret = process.env[webhookSecretVar(account)];
  return secret && secret.length >= 16 ? secret : null;
}

/** Can this shop take a card payment right now? */
export function stripeConfiguredForStore(slug: string): boolean {
  return secretKeyForStore(slug) !== null;
}

/**
 * Is this order's shop owned by the account that just sent us a webhook?
 *
 * The guard against the two accounts being confused for each other. Each
 * owner's Stripe posts to its own endpoint, so an event arriving on owner
 * A's URL about an order belonging to one of owner B's shops is either a
 * mistake in the dashboard or somebody trying it on. Either way it must not
 * mark the order paid: a signature only proves WHO sent the event, never
 * that the event is theirs to send.
 */
export function accountOwnsStore(account: StripeAccount, slug: string): boolean {
  const owner = accountForStore(slug);
  return owner !== null && owner === account;
}
