import type { Metadata } from "next";
import Link from "next/link";
import "../kuro.css";
import { KuroHeader } from "@/components/kuro/KuroHeader";
import { loadCart } from "@/lib/cart/cart";
import { OrderSummary } from "@/components/cart/OrderPanel";
import { storeBySlug } from "@/lib/stores";

export const metadata: Metadata = {
  title: "Your basket · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * The basket as a page.
 *
 * The basket is normally a panel over the menu — that is where somebody is
 * standing when they think about it. This page is the same panel's contents
 * in a column, for the two cases the panel cannot cover: arriving at /cart
 * from somewhere with no panel to open, and a browser running no JavaScript
 * at all, where every control here still works because all of them are forms.
 *
 * It renders `OrderSummary`, the same component, so the two can never drift
 * into showing different money for the same basket.
 */
export default async function CartPage() {
  const cart = await loadCart();
  const store = storeBySlug(cart.store);

  return (
    <>
      <KuroHeader />
      <main className="mx-auto w-full max-w-[560px] px-5 pt-6 pb-20">
        <Link
          href="/menu"
          className="text-[13.5px] underline underline-offset-4"
          style={{ color: "var(--muted)" }}
        >
          ← Back to the menu
        </Link>

        <h1 className="kuro-serif mt-3 text-[34px] leading-none">Your order</h1>
        <p className="mt-2 text-[14px]" style={{ color: "var(--muted)" }}>
          Collecting from {store.name} · {store.street}, {store.city}
        </p>

        <div
          className="mt-6 flex min-h-[320px] flex-col overflow-hidden rounded-3xl border"
          style={{ borderColor: "var(--line-strong)", background: "var(--bg-panel)" }}
        >
          <OrderSummary cart={cart} />
        </div>
      </main>
    </>
  );
}
