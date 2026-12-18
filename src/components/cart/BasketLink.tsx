"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { panelHref, supportsBasketPanel } from "@/lib/cart/panel";

/**
 * The header's basket button.
 *
 * A client component for one reason: it has to know what page it is on. On
 * the menu and on a dish the basket is a panel that opens over what you are
 * reading, so the button adds `?basket=1` to the address you are already at.
 * Everywhere else there is no panel to open and it goes to /cart, which shows
 * the same thing as a page.
 *
 * It reads the path and nothing else — deliberately not the query string,
 * which would pull `useSearchParams` into every page carrying this header and
 * make each of them declare a Suspense boundary for a button.
 */
export function BasketLink({ count }: { count: number }) {
  const pathname = usePathname();

  const href =
    count === 0 ? "/menu" : supportsBasketPanel(pathname) ? panelHref(pathname) : "/cart";

  return (
    <Link
      href={href}
      scroll={false}
      className="kuro-cta !px-4 !py-2.5 !text-[13px] whitespace-nowrap sm:!px-6 sm:!py-3 sm:!text-[14px] md:order-4"
    >
      {count > 0 ? `Basket · ${count}` : "Start an order"}
    </Link>
  );
}
