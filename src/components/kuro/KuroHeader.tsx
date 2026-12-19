import Link from "next/link";
import { orderUrl, orderFallbackTel } from "@/lib/ordering";
import { chosenStore, hasChosenStore } from "@/lib/store-choice";
import { LogoMenu } from "./LogoMenu";
import { StorePicker } from "./StorePicker";

/**
 * The counter's header.
 *
 * No cart and no account link. Ordering is DoorDash's, and nobody but the
 * owner has a reason to sign in — so the login lives at /admin and is not
 * advertised here. A customer should never learn this site has a login.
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

  const orderButton = href ? (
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
          <LogoMenu phone={store.phone} />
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
        </nav>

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
