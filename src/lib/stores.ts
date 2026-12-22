/**
 * The three shops.
 *
 * This site was built as though there were one, because that is how the work
 * started: one address, one phone number, one set of hours, all written into
 * the pages. There are three, and a customer in Paterson who orders from the
 * New Brunswick link gets food from the wrong kitchen.
 *
 * So this is where a shop is defined, and everything that differs between them
 * belongs here rather than inline in a page.
 *
 * The ordering links are DoorDash's, one per shop, issued by their account
 * team. They carry no `?pickup=true` on purpose: all three stores take
 * delivery as well, and that parameter drops a delivery customer into pickup
 * mode and makes them notice they have left this site.
 */

export type StoreSlug = "new-brunswick" | "sayreville" | "paterson";

export type Store = {
  slug: StoreSlug;
  /** What the picker calls it — how somebody local would say it. */
  name: string;
  street: string;
  city: string;
  postcode: string;
  /**
   * Null where the number is not confirmed. DoorDash lists the same number
   * for Sayreville and Paterson, which cannot be right for both, and a wrong
   * number on a restaurant's own site sends customers to a stranger. Until
   * Shahzad confirms them, those two shops show no number and the button goes
   * to their ordering page instead.
   */
  phone: string | null;
  /**
   * Whose Stripe account this shop's money goes into.
   *
   * There are two businesses here. New Brunswick is one owner's; Sayreville
   * and Paterson are the other's. So the accounts are keyed by OWNER rather
   * than by shop — keying them by shop would mean the second owner's two
   * shops each holding a copy of the same key, which is how you rotate one,
   * forget the other, and take payments into a key that no longer works.
   *
   * It lives here, in code, rather than in the database on purpose. Getting
   * it wrong sends one owner's takings to the other, and a value in a file
   * is reviewed in a diff; a row in a settings table is changed by whoever
   * is looking at the screen.
   */
  stripeAccount: StripeAccount;
  /** DoorDash's id for this shop. The dish ids in doordash-items.ts are per store. */
  doordashStoreId: string;
  /** This shop's ordering page. */
  orderUrl: string;
};

/**
 * The two Stripe accounts: one per owner, not one per shop.
 *
 * Deliberately not named after people. Owners change, and a constant called
 * after somebody who sold up three years ago is a constant nobody dares
 * rename.
 */
export type StripeAccount = "owner-a" | "owner-b";

export const STORES: readonly Store[] = [
  {
    slug: "new-brunswick",
    name: "New Brunswick",
    street: "152 Easton Ave",
    city: "New Brunswick",
    postcode: "NJ 08901",
    phone: "+18482021430",
    stripeAccount: "owner-a",
    doordashStoreId: "25676460",
    orderUrl:
      "https://order.online/business/1013632/store/shahzad-s-halal-food-new-brunswick-25676460",
  },
  {
    slug: "sayreville",
    name: "Sayreville",
    street: "993 U.S. 9",
    city: "Parlin",
    postcode: "NJ 08859",
    phone: "+16095279480",
    stripeAccount: "owner-b",
    doordashStoreId: "2565313",
    orderUrl: "https://order.online/business/1013632/store/shahzad-s-halal-food-us-9-2565313",
  },
  {
    slug: "paterson",
    name: "Paterson",
    street: "293 Grand St",
    city: "Paterson",
    postcode: "NJ 07501",
    phone: "+19733413114",
    stripeAccount: "owner-b",
    doordashStoreId: "36483057",
    orderUrl:
      "https://order.online/business/1013632/store/shahzad-s-halal-food-293-grand-st-36483057",
  },
] as const;

/**
 * Where somebody who has not chosen goes.
 *
 * New Brunswick, because it is the shop this site was written around — its
 * address and number are the ones on the pages — so a customer who never
 * touches the picker sees a site that agrees with itself.
 */
export const DEFAULT_STORE: StoreSlug = "new-brunswick";

export function storeBySlug(slug: string | undefined | null): Store {
  return STORES.find((s) => s.slug === slug) ?? STORES.find((s) => s.slug === DEFAULT_STORE)!;
}

export function isStoreSlug(value: string | undefined | null): value is StoreSlug {
  return STORES.some((s) => s.slug === value);
}

/** "152 Easton Ave, New Brunswick, NJ 08901" */
export function fullAddress(store: Store): string {
  return `${store.street}, ${store.city}, ${store.postcode}`;
}

/**
 * One shop's address and number, as a single line.
 *
 * This line was written out by hand in about ten places — the hero, two
 * legal pages, the unsubscribe and join footers, the email shell — all of
 * them New Brunswick's, all of them shown to whoever happened to be
 * reading. That duplication is the reason the wrong town kept surviving a
 * fix: there was no one place to change. There is now.
 */
export function contactLine(store: Store): string {
  const address = fullAddress(store);
  return store.phone ? `${address} · ${prettyPhone(store.phone)}` : address;
}

/**
 * Every shop, for the places that have no one shop to name.
 *
 * An email is not rendered in somebody's browser, so it cannot read the
 * shop they picked — and an offer goes to the whole list rather than to one
 * counter. Naming New Brunswick there was a guess that was wrong two times
 * in three. Naming all three is the honest version, and it lets somebody
 * ring whichever one is theirs.
 *
 * FULL addresses, not just the towns. A marketing email has to carry a real
 * postal address to be legal in the US, and tests/unit/unsubscribe.test.ts
 * holds that down — an earlier version of this listed the phone numbers
 * alone and quietly broke it.
 */
export function allShopsContactLines(): string[] {
  return STORES.map(contactLine);
}

/** (848) 202-1430, from +18482021430. */
export function prettyPhone(phone: string): string {
  const d = phone.replace(/\D/g, "").replace(/^1/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : phone;
}
