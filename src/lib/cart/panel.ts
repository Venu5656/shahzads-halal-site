/**
 * Where the basket panel lives.
 *
 * The panel is a query parameter on the page you are already on, not a route,
 * so opening it keeps the menu behind it. Two places need to agree about the
 * spelling — the header button that opens it and the pages that render it —
 * and after an item is added the server action needs to send the customer
 * back to the page they were on with it open. Hence one small module with no
 * imports, safe to use from a client component, a server component and a
 * server action alike.
 */

export const BASKET_PARAM = "basket";

/** Pages that render the panel. Anywhere else, the basket is /cart. */
export function supportsBasketPanel(pathname: string): boolean {
  return pathname === "/menu" || pathname.startsWith("/menu/");
}

/** The same page, with the panel open. */
export function panelHref(pathname: string): string {
  return `${pathname}?${BASKET_PARAM}=1`;
}

/**
 * Where to go after something is added to the basket.
 *
 * `returnTo` arrives in a form field, so it is a claim and not proof: a value
 * that is not a plain same-site path is thrown away rather than followed.
 * An open redirect out of a shop's own add-to-basket button would be a gift
 * to anybody phishing its customers.
 */
export function afterAddHref(returnTo: string | null): string {
  if (!returnTo || !returnTo.startsWith("/") || returnTo.startsWith("//")) return "/cart";
  const path = returnTo.split("?")[0]!.split("#")[0]!;
  return supportsBasketPanel(path) ? panelHref(path) : "/cart";
}
