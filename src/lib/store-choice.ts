import "server-only";
import { cookies } from "next/headers";
import { isStoreSlug, storeBySlug, type Store } from "@/lib/stores";

/**
 * Which shop the customer is ordering from.
 *
 * A cookie, not a URL segment and not an account. The choice has to survive
 * moving from the homepage to a dish to the full menu, because the moment it
 * does not is the moment somebody builds an order in their head for one shop
 * and gets handed to another. A cookie does that with no sign-in and no
 * /new-brunswick/menu/chicken-over-rice URLs to maintain.
 *
 * Read on the server rather than the browser on purpose. Every "Order now"
 * href is built from this, so if it were read after hydration the links would
 * be served pointing at New Brunswick and corrected a moment later — and a
 * customer who tapped during that moment would be sent to the wrong kitchen.
 * Served right or not served.
 *
 * The cost is that any page reading this is rendered per request. The pages
 * with an order button on them already were.
 */

export const STORE_COOKIE = "store";

/**
 * Set once somebody has been asked, whether or not they answered.
 *
 * Separate from the choice itself on purpose. Treating "dismissed the
 * question" as "chose New Brunswick" would put a decision in their mouth and
 * then show it back to them as settled — and the whole reason the question
 * exists is that the three shops charge different prices.
 */
export const STORE_PROMPT_COOKIE = "store_asked";

/** A year. Long enough that a regular never picks twice. */
export const STORE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The chosen shop, or New Brunswick for somebody who has not chosen. */
export async function chosenStore(): Promise<Store> {
  const jar = await cookies();
  return storeBySlug(jar.get(STORE_COOKIE)?.value);
}

/**
 * Whether they actually chose, as opposed to being defaulted.
 *
 * The difference matters for what the page says: a default must not be
 * presented as their decision, or somebody in Paterson reads "New Brunswick"
 * as confirmation rather than as a prompt.
 */
export async function hasChosenStore(): Promise<boolean> {
  const jar = await cookies();
  return isStoreSlug(jar.get(STORE_COOKIE)?.value);
}

/**
 * Whether to put the question in front of them.
 *
 * Only on their first visit, and only until they have either chosen or waved
 * it away. A prompt that comes back every page is a cookie banner, and people
 * learn to dismiss those without reading — which would defeat the point, since
 * somebody in Paterson who never answers is quoted New Brunswick's prices.
 */
export async function shouldAskForStore(): Promise<boolean> {
  const jar = await cookies();
  if (isStoreSlug(jar.get(STORE_COOKIE)?.value)) return false;
  return jar.get(STORE_PROMPT_COOKIE)?.value !== "1";
}

// ------------------------------------------------------------- order method

/**
 * Takeout or delivery — the second question.
 *
 * A separate cookie from the shop because they are answered together but
 * changed independently: somebody who picked up last week may want delivery
 * tonight from the same shop, and a single combined value would make changing
 * one look like changing both.
 *
 * "delivery" does not mean we deliver. It means the customer is handed to this
 * shop's own DoorDash ordering link, which carries no commission — the whole
 * argument for sending them there rather than letting them open the app.
 */
export const ORDER_MODE_COOKIE = "order_mode";

export type OrderMode = "takeout" | "delivery";

export function isOrderMode(value: string | undefined | null): value is OrderMode {
  return value === "takeout" || value === "delivery";
}

/** What they chose, or null if they have not been asked yet. */
export async function chosenOrderMode(): Promise<OrderMode | null> {
  const jar = await cookies();
  const value = jar.get(ORDER_MODE_COOKIE)?.value;
  return isOrderMode(value) ? value : null;
}

/**
 * Whether to put the two questions in front of them.
 *
 * Both have to be answered before the prompt stops: a customer who picked a
 * shop but never said takeout or delivery would otherwise land on a dish page
 * with no way to know which button it should be showing.
 */
export async function shouldAskOrderMode(): Promise<boolean> {
  return (await chosenOrderMode()) === null;
}
