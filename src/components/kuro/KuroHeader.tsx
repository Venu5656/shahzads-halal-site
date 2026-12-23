import Link from "next/link";
import { orderUrl, orderFallbackTel } from "@/lib/ordering";
import { chosenStore, hasChosenStore } from "@/lib/store-choice";
import { LogoMenu } from "./LogoMenu";
import { StorePicker } from "./StorePicker";
import { chosenOrderMode } from "@/lib/store-choice";
import { cartCount } from "@/lib/cart/cart";
import { getCurrentUser } from "@/lib/auth/dal";
import { shopTakesOrders } from "@/lib/orders/window";
import { BasketLink } from "@/components/cart/BasketLink";

/**
 * The counter's header.
 *
 * It carries a basket and a way into an account, both of which it once
 * deliberately did not. That was right while ordering belonged to the
 * delivery page and the only login was the owner's — a customer had no
 * reason to sign in and seeing a login would only have puzzled them. Orders
 * and points are ours now, so a customer who has a balance needs somewhere
 * to see it, and a page nothing links to is a page nobody finds.
 *
 * Still a server component, and still nothing here that changes after the
 * page is sent — but it is now rendered per request, because which shop the
 * customer picked decides where "Order now" goes and that cannot be guessed
 * at build time.
 *
 * TWO LINES ON A PHONE. Four things wanted that one row — the menu button,
 * the name, the shop and "Order now" — and the button was running off the
 * right edge. The first line is what the shop is called and how to order from
 * it; the shop picker gets a line of its own underneath, where it can say
 * "Ordering from New Brunswick" instead of being squeezed down to a word.
 *
 * It is ONE picker, not one per breakpoint. `md:contents` dissolves the
 * first-line wrapper at desktop width so its children become items of the
 * header's own row, and `md:order-*` puts them back in reading order with the
 * picker beside the button again. Rendering it twice and hiding one by
 * breakpoint would have put two of every form in the page.
 *
 * `showStorePicker` is off in the manager. That screen has a shop selector of
 * its own — the one that decides whose PRICES he is editing — and a second,
 * differently-meaning shop control in the header above it is the kind of thing
 * somebody gets wrong once at one in the morning. It also gave the phone back
 * the line it needs: with both bars stacked, the first dish sat below the
 * fold.
 */
export async function KuroHeader({ showStorePicker = true }: { showStorePicker?: boolean } = {}) {
  const store = await chosenStore();
  const chosen = await hasChosenStore();
  const href = orderUrl("header", { store });
  /*
   * The way back to delivery, which until now did not exist anywhere once
   * somebody had chosen collection. Tagged separately from the header's
   * own button so its use can be told apart in the shop's reporting.
   */
  const deliveryHref = orderUrl("nav-delivery", { store });
  const mode = await chosenOrderMode();
  const takesOrders = await shopTakesOrders(store.slug);
  const basket = mode === "delivery" || !takesOrders ? 0 : await cartCount();
  const user = await getCurrentUser();

  /*
   * The button is the basket unless they asked for delivery.
   *
   * Not "unless they asked for collection": nobody who chose delivery is
   * still here — that answer takes them to the delivery page on the spot — so
   * the only people with no answer recorded are the ones who waved the panel
   * away, and they are collecting until they say otherwise. Reading it the
   * other way round is what left a dismissed panel with no way to order here
   * at all.
   */
  /*
   * A shop still on its own ordering page gets the button it always had.
   * New Brunswick went first; the other two are switched on one at a time,
   * and until then nothing about them should change.
   */
  const orderButton = mode !== "delivery" && takesOrders ? (
    <BasketLink count={basket} />
  ) : href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      className="kuro-cta !px-4 !py-2.5 !text-[13px] whitespace-nowrap sm:!px-6 sm:!py-3 sm:!text-[14px] md:order-4"
    >
      Order now
    </a>
  ) : (
    /* The link would not build. A button that goes nowhere is worse than a
       phone number that works, so this falls back rather than pretending. */
    <a
      href={`tel:${orderFallbackTel(store)}`}
      className="kuro-cta !px-4 !py-2.5 !text-[13px] whitespace-nowrap sm:!px-6 sm:!py-3 sm:!text-[14px] md:order-4"
    >
      Call to order
    </a>
  );

  return (
    <header className="relative z-40 flex flex-col gap-2.5 px-5 py-4 sm:px-10 md:flex-row md:items-center md:gap-6 md:py-6">
      {/* First line: who this is, and how to order from it. */}
      <div className="flex items-center justify-between gap-3 md:contents">
        {/* Below md the links do not fit, so the logo carries them. At md and
            up the nav is on the header already and the logo goes home, which
            is what a logo should do when there is room for both. */}
        <div className="md:hidden">
          <LogoMenu
            account={
              user
                ? { href: "/account", label: "Your account" }
                : { href: "/login", label: "Log in" }
            }
            phone={store.phone}
            deliveryHref={deliveryHref}
          />
        </div>

        <Link
          href="/"
          className="hidden items-center gap-3 md:order-1 md:flex"
          aria-label="Shahzad's Halal Food, home"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/img/logo.png"
            alt=""
            width={38}
            height={38}
            className="size-9 shrink-0 object-contain"
            style={{ filter: "drop-shadow(0 0 12px rgb(226 58 47 / 0.5))" }}
          />
          <span
            className="kuro-serif text-[21px] whitespace-nowrap sm:text-[24px]"
            style={{ letterSpacing: "0.26em" }}
          >
            SHAHZAD&rsquo;S
          </span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-8 md:order-2 md:flex">
          {[
            { href: "/menu", label: "Menu" },
            { href: "/#sauces", label: "Sauces" },
            { href: "/#hours", label: "Hours" },
            { href: "/#deals", label: "Deals" },
          ].map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="text-[15px] transition-colors"
              style={{ color: "var(--muted)" }}
            >
              {item.label}
            </Link>
          ))}

          {/* Desktop has the same dead end as the phone did: once the basket
              is the header button, nothing here leads to delivery. In the
              accent rather than as a second filled button, so it reads as
              the one different thing in the row without competing with the
              order button at the end of it. */}
          {deliveryHref && (
            <a
              href={deliveryHref}
              target="_blank"
              rel="noopener"
              className="text-[15px] font-semibold transition-colors"
              style={{ color: "var(--accent)" }}
            >
              Delivery
            </a>
          )}
        </nav>

        {/* Into their account, or into having one.
         *
         * A disc with an initial rather than the word "Account", because at
         * this size the word competes with the order button beside it, and
         * the order button is what this header is for. Signed out it is the
         * word "Log in", since an initial of nobody means nothing. */}
        {user ? (
          <Link
            href="/account"
            aria-label={`Your account, ${user.name}`}
            title="Your account"
            className="grid size-9 shrink-0 place-items-center rounded-full border text-[14px] font-bold md:order-5"
            style={{ borderColor: "var(--line-strong)", color: "var(--ink)" }}
          >
            {user.name.trim().charAt(0).toUpperCase() || "?"}
          </Link>
        ) : (
          /* Hidden on the narrowest screens, where "Log in" beside a full
             order button pushed the button off the right edge. It is in the
             logo menu there instead. The signed-in disc above stays at every
             width: it is 36px, and it is how somebody checks their points. */
          <Link
            href="/login"
            className="hidden shrink-0 text-[13px] whitespace-nowrap sm:inline md:order-5"
            style={{ color: "var(--muted)" }}
          >
            Log in
          </Link>
        )}

        {orderButton}
      </div>

      {/* Second line on a phone; back beside the button at desktop width.
          ml-auto rather than the header being justify-between, so the picker
          and the button stay next to each other instead of being pushed to
          opposite ends of a wide screen. */}
      {showStorePicker ? (
        <div className="md:order-3 md:ml-auto">
          <StorePicker store={store} chosen={chosen} />
        </div>
      ) : null}
    </header>
  );
}
