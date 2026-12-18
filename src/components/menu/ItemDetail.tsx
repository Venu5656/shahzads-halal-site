import { isSoldOut, type PricedItem } from "@/lib/menu/pricing";
import { orderUrl } from "@/lib/ordering";
import { ItemOrderForm } from "./ItemOrderForm";
import type { Store } from "@/lib/stores";

export type DetailItem = PricedItem & {
  description: string;
  imagePath: string;
  badge?: string | null;
};

/**
 * One dish, configured.
 *
 * This is where the order is actually built now. It used to be a description —
 * the option groups rendered as read-only text, under a button that handed the
 * customer to the delivery page to choose all over again — and for a while it
 * was both at once: the same rice and the same sauces printed as prose and
 * then offered again as radio buttons three inches below. The prose is gone.
 * Anything worth knowing about the choices is in the choices.
 *
 * The price is gone from here too, for the same reason. Both things that
 * render this — the dish page and the menu's dialog — already print it in
 * their own header, and the running total on the basket button is the number
 * that matters once somebody starts picking.
 *
 * **Collection is the default, and the only state with no cookie behind it.**
 * Delivery is a departure: answering "deliver it" in the opening panel sends
 * the customer straight to that shop's delivery page, so nobody who is still
 * here has chosen it. Somebody who dismissed the panel, or whose cookie has
 * expired, is a collection customer until they say otherwise — which is the
 * opposite of how this read before, where an unanswered question meant the
 * pickers never appeared and the only button on the page left the site.
 *
 * The shop arrives as a prop rather than being read here, because this same
 * component renders inside the menu's dialog, which is a client component.
 * Whoever renders it reads the cookie on the server and passes the answer
 * down, so the delivery link is right in the markup that is sent.
 */
export function ItemDetail({
  item,
  store,
  mode,
  takesOrders = true,
}: {
  item: DetailItem;
  store: Store;
  /**
   * False for a shop still handing its orders to its own ordering page.
   *
   * New Brunswick went first; the other two are switched on one at a time.
   * Until then they behave exactly as the whole site did before any of
   * this — a button that opens the dish on their page — because a basket
   * they cannot check out with is worse than no basket.
   */
  takesOrders?: boolean;
  /**
   * Only "delivery" changes anything: it means somebody came back to the site
   * after being handed over, and the honest thing to show them is the way
   * back out. Null — never asked, or dismissed — is collection.
   */
  mode?: "takeout" | "delivery" | null;
}) {
  const soldOut = isSoldOut(item);
  const href = orderUrl(`item-${item.slug}`, { store, dish: item.slug });

  if (soldOut) {
    return (
      <p className="text-[15px]" style={{ color: "var(--muted)" }}>
        This one is off tonight. Everything else is on.
      </p>
    );
  }

  // Either reason to hand over looks the same to a customer: a button that
  // opens this dish on the page that can actually take the order.
  if ((mode === "delivery" || takesOrders === false) && href) {
    return (
      <div>
        <a href={href} target="_blank" rel="noopener" className="kuro-cta">
          Order now
          <span aria-hidden="true" className="text-[17px] leading-none">→</span>
        </a>
        <p className="kuro-label mt-4" style={{ color: "var(--muted-dim)" }}>
          {takesOrders === false
            ? `Ordered on ${store.name}'s own page · prices confirmed there`
            : "You picked delivery · prices confirmed at checkout"}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <ItemOrderForm item={item} />
      {href ? (
        <p className="text-[13.5px]" style={{ color: "var(--muted-dim)" }}>
          Want it brought to you instead?{" "}
          <a
            href={href}
            target="_blank"
            rel="noopener"
            className="underline underline-offset-4"
            style={{ color: "var(--muted)" }}
          >
            Switch to delivery
          </a>
          .
        </p>
      ) : null}
    </div>
  );
}
