/**
 * Where "Order now" goes.
 *
 * Ordering, payment, tracking and support all belong to DoorDash. This site's
 * job ends at the moment someone decides what they want: it shows the food and
 * hands them over.
 *
 * The link is DoorDash's direct-delivery programme — Dashers do the delivery,
 * but the ordering page is Shahzad's and carries no DoorDash branding. The
 * customer should not be able to tell they have left. So nothing on this site
 * says "order on DoorDash", shows their logo, or otherwise breaks the illusion
 * that it is all one shop. Just "Order now".
 *
 * Two things changed when this stopped being one shop.
 *
 * It takes a STORE. There are three kitchens and one of them is an hour from
 * the other two, so a single business-wide link made every customer choose a
 * location after they arrived — and a customer who picked New Brunswick here
 * and Paterson there got food from the wrong kitchen. The link now comes from
 * the shop they chose, and `src/lib/stores.ts` is where a shop is defined.
 *
 * It takes a DISH. order.online opens a dish when `?itemId=` names one, which
 * is the whole reason this is worth doing: somebody reading about Chicken Over
 * Rice here lands on Chicken Over Rice there, with its add-to-cart open, at
 * their own shop. The ids are DoorDash's and differ per store, so they live in
 * a generated table — see scripts/doordash-items.mjs.
 *
 * What has NOT changed is the property that keeps a dead button off the page:
 * anything this cannot turn into a real https link comes back null, and null
 * makes the caller offer the phone instead. A broken string would put a button
 * on the site that silently goes nowhere, which is worse than no link at all.
 *
 * It does not build a cart. The Storefront endpoint that would have let this
 * site hold one and hand it over at checkout was deprecated by DoorDash, so
 * the handover is still a link — just a much better aimed one.
 */

import { DOORDASH_ITEMS } from "@/lib/ordering/doordash-items";
import { DEFAULT_STORE, storeBySlug, type Store, type StoreSlug } from "@/lib/stores";

export type OrderTarget = {
  /** The shop the customer chose. Defaults to New Brunswick. */
  store?: Store | StoreSlug | null;
  /** A dish slug, to open that dish rather than the menu. */
  dish?: string | null;
};

function resolveStore(store: OrderTarget["store"]): Store {
  if (store && typeof store === "object") return store;
  return storeBySlug(store ?? DEFAULT_STORE);
}

/**
 * The ordering link for one shop, tagged with where the customer came from
 * and, when we know it, aimed at one dish.
 *
 * `source` is how Shahzad can tell, in DoorDash's own reporting, which orders
 * this site sent him, and which button sent them. Without it there is no way
 * to show the site is worth having.
 */
export function orderUrl(source: string, target: OrderTarget = {}): string | null {
  const store = resolveStore(target.store);
  try {
    const url = new URL(store.orderUrl);
    // A store link is a constant in this repo, so a failure here is a typo
    // rather than bad input — but it is the kind of typo that would ship a
    // button pointing at nothing, so it is still checked.
    if (url.protocol !== "https:" || !url.hostname) return null;

    const item = target.dish ? DOORDASH_ITEMS[target.dish]?.[store.slug] : undefined;
    if (item) url.searchParams.set("itemId", item.itemId);

    url.searchParams.set("utm_source", "website");
    url.searchParams.set("utm_medium", "referral");
    url.searchParams.set("utm_campaign", source);
    return url.toString();
  } catch {
    return null;
  }
}

/** True when this shop can be ordered from at all. */
export function orderingReady(store?: Store | StoreSlug | null): boolean {
  return orderUrl("probe", { store }) !== null;
}

/**
 * Whether this dish opens itself at this shop, or only the shop's menu.
 *
 * Worth knowing so a page can say "opens this dish" honestly, and so the
 * four dishes with no DoorDash counterpart — the Salad Platter, the Grilled
 * Chicken Sandwich, tahini and buffalo dips — do not claim something untrue.
 */
export function deepLinksToDish(dish: string, store: Store | StoreSlug): boolean {
  const slug = typeof store === "object" ? store.slug : store;
  return Boolean(DOORDASH_ITEMS[dish]?.[slug]);
}

/**
 * What DoorDash was charging for this dish at this shop when the menu was
 * last read, in cents, or null if it is not on their menu there.
 *
 * Not for display — this site shows Shahzad's own prices. It is here so a
 * mismatch can be found deliberately, because the three shops do not charge
 * the same: Chicken Over Rice is $12.99 in New Brunswick and $14.00 in
 * Sayreville, and this site currently shows one number to everybody.
 */
export function doordashPriceCents(dish: string, store: Store | StoreSlug): number | null {
  const slug = typeof store === "object" ? store.slug : store;
  return DOORDASH_ITEMS[dish]?.[slug]?.priceCents ?? null;
}

/**
 * Where to send someone when the link will not build.
 *
 * The shop's own number. It used to be New Brunswick's for everybody,
 * because at the time that was the only confirmed line — DoorDash listed one
 * number for both of the others, which could not be right for both. The
 * owner has since given us all three, so "call to order" now rings the
 * counter the customer is actually ordering from.
 *
 * New Brunswick remains the last resort, for a shop added to stores.ts
 * later with no number yet: a dead tel: link is worse than the wrong shop,
 * because at least somebody answers.
 */
export function orderFallbackTel(store: Store): string {
  return store.phone ?? "+18482021430";
}
