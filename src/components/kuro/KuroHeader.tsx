import Link from "next/link";
import { orderUrl, ORDER_FALLBACK_TEL } from "@/lib/ordering";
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
 */
export async function KuroHeader() {
  const store = await chosenStore();
  const chosen = await hasChosenStore();
  const href = orderUrl("header", { store });

  return (
    <header className="relative z-40 flex items-center justify-between gap-6 px-6 py-6 sm:px-10">
      {/* Below md the links do not fit, so the logo carries them. At md and
          up the nav is on the header already and the logo goes home, which is
          what a logo should do when there is room for both. */}
      <div className="md:hidden">
        <LogoMenu />
      </div>

      <Link
        href="/"
        className="hidden items-center gap-3 md:flex"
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

      <nav aria-label="Main" className="hidden items-center gap-8 md:flex">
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

      {/* The shop and the button that points at it, read in one glance. */}
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <StorePicker store={store} chosen={chosen} />

        {href ? (
          <a href={href} target="_blank" rel="noopener" className="kuro-cta !px-4 !py-2.5 !text-[13px] whitespace-nowrap sm:!px-6 sm:!py-3 sm:!text-[14px]">
            Order now
          </a>
        ) : (
          /* The link would not build. A button that goes nowhere is worse than
             a phone number that works, so this falls back rather than
             pretending. */
          <a href={`tel:${ORDER_FALLBACK_TEL}`} className="kuro-cta !px-4 !py-2.5 !text-[13px] whitespace-nowrap sm:!px-6 sm:!py-3 sm:!text-[14px]">
            Call to order
          </a>
        )}
      </div>
    </header>
  );
}
