import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import "../kuro.css";
import { getCurrentUser } from "@/lib/auth/dal";
import { loadCart } from "@/lib/cart/cart";
import { quoteCurrentCart } from "@/lib/orders/place";
import { orderingWindow } from "@/lib/orders/window";
import { KuroHeader } from "@/components/kuro/KuroHeader";
import {
  CheckoutForm,
  type CheckoutLine,
  type CheckoutPreview,
} from "@/components/checkout/CheckoutForm";
import { stripeConfiguredForStore } from "@/lib/payments/accounts";
import { storeBySlug } from "@/lib/stores";
import { formatCents } from "@/lib/money";
import { MIN_REDEEM_SUBTOTAL_CENTS } from "@/lib/loyalty/rules";
import { PICKUP_LEAD_MINUTES } from "@/lib/hours";
import type { RedeemRefusal } from "@/lib/loyalty/rules";

export const metadata: Metadata = {
  title: "Checkout · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/*
 * Why a reward cannot be used on this order.
 *
 * "below-threshold" is deliberately absent. It is not a refusal in the way
 * the others are — it is the ordinary state of every customer who has not
 * saved up yet, which on a new account is all of them, and answering their
 * first order with "you need 100 points" is a door closing. That case gets
 * the meter instead, which says the same thing forwards.
 */
const REFUSAL_WORDS: Record<Exclude<RedeemRefusal, "below-threshold">, string> = {
  "below-minimum-order": `Rewards apply to orders of ${formatCents(MIN_REDEEM_SUBTOTAL_CENTS)} and over.`,
  "no-qualifying-item": "Rewards need some food in the basket, not only drinks or dessert.",
  "nothing-to-discount": "There is nothing in the basket to take it off.",
};

export default async function CheckoutPage() {
  /*
   * No sign-in gate.
   *
   * This page used to redirect anybody without a session to a login box,
   * which is where a basket built at one in the morning went to die. A guest
   * gives their name, mobile and email on the form below and that becomes
   * the account — see `payForOrder`, which owns the rule that details we
   * already know can never sign somebody in without a code.
   *
   * A guest has no points, so the reward machinery quotes against zero and
   * the meter tells them what their first order will start them off with.
   */
  const user = await getCurrentUser();
  const pointsBalance = user?.pointsBalance ?? 0;

  const cart = await loadCart();
  if (cart.lines.length === 0) redirect("/cart");

  const store = storeBySlug(cart.store);
  const window = await orderingWindow(cart.store);
  /* Per shop: one owner can be connected to Stripe while the other is not. */
  const cardsLive = stripeConfiguredForStore(cart.store);

  // Both versions, so ticking the reward box needs no round trip.
  const [on, off] = await Promise.all([
    quoteCurrentCart({ pointsBalance, useReward: true }),
    quoteCurrentCart({ pointsBalance, useReward: false }),
  ]);

  const toPreview = (q: typeof on.quote): CheckoutPreview => ({
    subtotalCents: q.subtotalCents,
    discountCents: q.discountCents,
    taxCents: q.taxCents,
    totalCents: q.totalCents,
    pointsSpent: q.pointsSpent,
    pointsAfter: q.pointsAfter,
    pointsEarned: q.pointsEarned,
    goodwillCents: q.goodwillCents,
    isFree: q.isFree,
  });

  const rewardAvailable = on.quote.discountCents > 0;
  const refusal = on.quote.rewardRefusedBecause;

  const lines: CheckoutLine[] = cart.lines.map((l) => ({
    id: l.id,
    name: l.item.name,
    categoryName: l.item.categoryName,
    imagePath: l.item.imagePath,
    quantity: l.quantity,
    options: l.priced?.selected.map((sel) => sel.optionName) ?? [],
    note: l.note,
    lineTotalCents: l.priced?.lineTotalCents ?? null,
  }));

  return (
    <>
      <KuroHeader showStorePicker={false} />
      {/* One narrow column at every width — the same measure as the basket
          panel, so the two screens are recognisably the same object rather
          than a phone layout and a desktop layout of the same order. */}
      <main className="mx-auto w-full max-w-[560px] px-5 pt-4 pb-20">
        <Link
          href="/cart"
          className="text-[13.5px] underline underline-offset-4"
          style={{ color: "var(--muted)" }}
        >
          ← Back to the basket
        </Link>
        <h1 className="kuro-serif mt-2.5 mb-5 text-[30px] leading-none">Checkout</h1>

        {!window.open ? (
          /*
           * No pay button at all while the kitchen is shut.
           *
           * `placeOrder` refuses too — that is the rule, and this is the
           * courtesy. Offering a disabled button, or one that fails when
           * pressed, is how somebody ends up unsure whether they have
           * been charged.
           */
          <section
            className="rounded-3xl border p-6 text-center"
            style={{ borderColor: "var(--accent)", background: "rgb(226 58 47 / 0.07)" }}
          >
            <p className="kuro-serif text-[24px] leading-none">
              {window.reason === "paused" ? "Not taking orders" : "The kitchen is closed"}
            </p>
            <p className="mx-auto mt-3 max-w-[38ch] text-[14.5px]" style={{ color: "var(--muted)" }}>
              {window.message}
            </p>
            <p className="mt-3 text-[13px]" style={{ color: "var(--muted-dim)" }}>
              Nothing has been charged, and your basket is still here.
            </p>
            <Link href="/cart" className="kuro-cta mt-5 !px-6 !py-3 !text-[14px]">
              Back to the basket
            </Link>
          </section>
        ) : (
        <CheckoutForm
          lines={lines}
          storeName={store.name}
          storeAddress={`${store.street}, ${store.city} ${store.postcode}`}
          readyMinutes={PICKUP_LEAD_MINUTES}
          withReward={toPreview(on.quote)}
          withoutReward={toPreview(off.quote)}
          rewardAvailable={rewardAvailable}
          rewardRefusal={
            refusal && refusal !== "below-threshold" ? REFUSAL_WORDS[refusal] : null
          }
          pointsBalance={pointsBalance}
          pointsEarning={off.quote.pointsEarned}
          signedIn={Boolean(user)}
          guestName={user?.name ?? ""}
          payLabel={cardsLive ? "Pay with card" : "Continue · card not live yet"}
        />
        )}

        {!cardsLive && (
          <p
            className="mt-5 rounded-2xl border p-4 text-[12.5px]"
            style={{ borderColor: "var(--line)", color: "var(--muted)" }}
          >
            <b style={{ color: "var(--ink)" }}>Development note:</b> no Stripe key is set, so this
            will create the order and take you to the tracking page without charging anything. Once
            the account is connected this button goes to Stripe&rsquo;s payment page and returns
            here afterwards.
          </p>
        )}
      </main>
    </>
  );
}
