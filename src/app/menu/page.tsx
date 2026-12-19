import type { Metadata } from "next";
import Link from "next/link";
import { MenuBrowser } from "@/components/menu/MenuBrowser";
import "../kuro.css";
import { KuroHeader } from "@/components/kuro/KuroHeader";
import { getMenu } from "@/lib/menu/queries";
import { chosenOrderMode, chosenStore, shouldAskForStore } from "@/lib/store-choice";
import { OrderPanel } from "@/components/cart/OrderPanel";
import { shopTakesOrders } from "@/lib/orders/window";
import { StorePrompt } from "@/components/kuro/StorePrompt";

/**
 * Never cached.
 *
 * The owner changes prices and marks dishes sold out from the manager, and a
 * menu that was rendered at build time would go on advertising last week's
 * prices and selling food the kitchen ran out of at one in the morning.
 *
 * This used to happen by accident: the root layout read cookies on every
 * request, which forced every page to render dynamically. Removing the cart
 * removed that, and these two pages quietly became static. They are the two
 * pages on the site whose content actually changes, so they say so themselves
 * rather than depending on something else's side effect.
 */
export const dynamic = "force-dynamic";


export const metadata: Metadata = {
  title: "Menu · Shahzad's Halal Food",
  description:
    "Platters over rice, gyros, cheesesteaks, wings and sides — every protein halal. New Brunswick, Sayreville and Paterson. Delivery and pickup.",
};

export default async function MenuPage({
  searchParams,
}: {
  searchParams: Promise<{ basket?: string }>;
}) {
  const store = await chosenStore();
  const mode = await chosenOrderMode();
  const askForStore = await shouldAskForStore();
  const categories = await getMenu(store.slug);
  const takesOrders = await shopTakesOrders(store.slug);
  // The basket is a panel over this page rather than a page of its own, so
  // adding a second thing does not mean navigating back to the food first.
  const showBasket = (await searchParams).basket === "1";

  return (
    <>
      {askForStore ? <StorePrompt /> : null}
      {/* No basket panel for a shop that cannot be checked out with. */}
      {showBasket && takesOrders ? <OrderPanel closeHref="/menu" /> : null}
      <KuroHeader />
      <main className="wrap pt-10 pb-28 sm:pt-14">
      {/* The heading, and nothing else.
       *
       * There was a paragraph beside it explaining that food is made to
       * order and that the three shops charge differently — true, and it
       * cost a third of a phone screen before the first dish. Somebody who
       * opened the menu came to read the menu. What that paragraph was
       * really doing was naming the shop whose prices these are, and the
       * line above does that in six words. */}
      <div className="mb-7 sm:mb-9">
        <span className="eyebrow">{store.name} · pickup &amp; delivery</span>
        <h1 className="mt-3 font-display text-[clamp(44px,9vw,96px)] leading-[0.88]">
          The{" "}
          <em className="font-serif text-[0.8em] font-bold tracking-[-0.03em] text-gold normal-case italic">
            menu
          </em>
        </h1>
      </div>

      <MenuBrowser categories={categories} store={store} mode={mode} takesOrders={takesOrders} />

      <p className="mt-14 text-center text-[15px] text-muted">
        Something missing?{" "}
        <Link href="/#visit" className="text-gold underline-offset-4 hover:underline">
          Call the store
        </Link>{" "}
        — we&apos;ll sort it out.
      </p>
      </main>
    </>
  );
}
