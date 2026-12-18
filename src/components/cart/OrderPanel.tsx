import Link from "next/link";
import { CartLineRow, type CartLineView } from "./CartLineRow";
import { OrderSummaryTable } from "@/components/order/OrderSummaryTable";
import { AppliedRow } from "@/components/order/Rows";
import { loadCart, type LoadedCart } from "@/lib/cart/cart";
import { quoteCurrentCart } from "@/lib/orders/place";
import { orderingWindow } from "@/lib/orders/window";
import { getCurrentUser } from "@/lib/auth/dal";
import { chosenOrderMode } from "@/lib/store-choice";
import { formatCents } from "@/lib/money";
import { storeBySlug } from "@/lib/stores";
import { MIN_REDEEM_SUBTOTAL_CENTS, REDEEM_THRESHOLD_POINTS } from "@/lib/loyalty/rules";
import { PICKUP_LEAD_MINUTES } from "@/lib/hours";

/**
 * The basket, as a panel over the menu.
 *
 * It opens with `?basket=1` on whatever page the customer is on, rather than
 * being a route of its own they have to come back from. That is the whole
 * point of a side panel: adding a gyro should not take the menu off the
 * screen, because the next thing somebody does after adding a gyro is add
 * fries. Sending them to /cart after every tap made a three-item order three
 * round trips through a page with no food on it.
 *
 * A URL rather than client state, so it is a server component: the lines are
 * re-priced from the database on every open, nothing about the basket is held
 * in the browser, it survives a reload and a second tab, and it works with no
 * JavaScript. The cost is a navigation to open it, which on a dynamic page is
 * the same request it would have made anyway.
 *
 * `closeHref` is where the X and the backdrop go — the same page without the
 * parameter. The caller builds it because only the caller knows what else is
 * in its query string.
 */

/** Turn a loaded cart into what the rows want. */
function toLines(cart: LoadedCart): CartLineView[] {
  return cart.lines.map((l) => ({
    id: l.id,
    name: l.item.name,
    categoryName: l.item.categoryName,
    imagePath: l.item.imagePath,
    quantity: l.quantity,
    note: l.note,
    options: l.priced?.selected.map((s) => s.optionName) ?? [],
    lineTotalCents: l.priced?.lineTotalCents ?? null,
    problems: l.problems,
  }));
}

/**
 * Everything inside the panel: the lines, the money and the way on.
 *
 * Shared with /cart, which is the same thing as a page for anyone who arrives
 * there directly or has JavaScript off and no panel to open.
 *
 * **The tax and the total are real here, not deferred to the checkout.** The
 * basket used to show a subtotal and the words "tax is added at checkout",
 * which is the one line in an order that makes somebody put their phone down:
 * a figure they cannot check against the money they have. It is quoted by the
 * same function the checkout charges from, with the reward deliberately left
 * off — applying it here and again there would show two different totals for
 * the same basket.
 */
export async function OrderSummary({ cart }: { cart: LoadedCart }) {
  const mode = await chosenOrderMode();
  const store = storeBySlug(cart.store);
  const lines = toLines(cart);

  if (lines.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
        <p className="kuro-serif text-[22px]">Nothing in it yet</p>
        <p className="text-[14.5px]" style={{ color: "var(--muted)" }}>
          Pick something off the menu and it lands here.
        </p>
        <Link href="/menu" className="kuro-cta !px-6 !py-3 !text-[14px]">
          See the menu
        </Link>
      </div>
    );
  }

  const user = await getCurrentUser();
  const window = await orderingWindow(cart.store);
  const { quote } = await quoteCurrentCart({
    pointsBalance: user?.pointsBalance ?? 0,
    useReward: false,
    cart,
  });

  /** Enough points for a reward, whether or not this basket can take it. */
  const hasReward = (user?.pointsBalance ?? 0) >= REDEEM_THRESHOLD_POINTS;
  const bigEnough = quote.subtotalCents >= MIN_REDEEM_SUBTOTAL_CENTS;

  return (
    <>
      <ul className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-5 py-4">
        {lines.map((l) => (
          <CartLineRow key={l.id} line={l} />
        ))}
      </ul>

      <div
        className="shrink-0 border-t px-5 pt-4"
        style={{
          borderColor: "var(--line)",
          background: "var(--bg-panel)",
          // Full height on a phone, so the button would otherwise sit on the
          // home indicator.
          paddingBottom: "max(16px, env(safe-area-inset-bottom))",
        }}
      >
        {cart.hasProblems && (
          <p
            className="mb-3.5 rounded-xl px-3.5 py-2.5 text-[13.5px] font-semibold"
            style={{ background: "rgb(226 58 47 / 0.12)", color: "var(--accent)" }}
          >
            Something above has changed since you added it. Fix those lines to carry on.
          </p>
        )}

        {hasReward ? (
          <div className="mb-4">
            <AppliedRow
              label={
                <>
                  Reward &middot; {user!.pointsBalance} points
                </>
              }
              pill={bigEnough ? "Use it at checkout" : `Needs ${formatCents(MIN_REDEEM_SUBTOTAL_CENTS)}`}
              // Never lit here. Nothing has come off this total yet, and a
              // row that looks applied beside a total that does not include
              // it is the one thing on this screen somebody would dispute.
              on={false}
            />
          </div>
        ) : null}

        <OrderSummaryTable figures={quote} />

        <p className="mt-3 text-[12.5px]" style={{ color: "var(--muted-dim)" }}>
          Ready about {PICKUP_LEAD_MINUTES} minutes after the kitchen accepts it.
        </p>

        {!window.open ? (
          /*
           * Closed, and said so here rather than at the pay button.
           *
           * Somebody who has built a basket at three in the morning should
           * find out before they have typed their name and card in, not
           * after. The basket itself is left alone — it is still there in
           * the morning.
           */
          <div
            className="mt-4 rounded-xl border p-3.5"
            style={{ borderColor: "var(--accent)", background: "rgb(226 58 47 / 0.07)" }}
          >
            <p className="text-[14px] font-semibold" style={{ color: "var(--accent)" }}>
              {window.reason === "paused" ? "Not taking orders" : "The kitchen is closed"}
            </p>
            <p className="mt-1 text-[13px]" style={{ color: "var(--muted)" }}>
              {window.message} Your basket keeps until then.
            </p>
          </div>
        ) : mode === "delivery" ? (
          // They came back after being handed to the delivery page. There is
          // no checkout here that could finish a delivery order, so say that
          // rather than offering a button that cannot do it.
          <p
            className="mt-4 rounded-xl border p-3.5 text-[13.5px]"
            style={{ borderColor: "var(--line)", color: "var(--muted)" }}
          >
            You asked for delivery, which is ordered on our delivery page. This basket is for
            collecting from {store.name}.
          </p>
        ) : (
          <Link
            href="/checkout"
            aria-disabled={cart.hasProblems || undefined}
            className="kuro-cta mt-4 w-full justify-center !py-4 !text-[16px]"
            style={
              cart.hasProblems
                ? {
                    background: "var(--line)",
                    color: "var(--muted)",
                    pointerEvents: "none",
                    boxShadow: "none",
                  }
                : undefined
            }
          >
            Go to checkout
          </Link>
        )}
      </div>
    </>
  );
}

/**
 * The panel itself: a backdrop that closes it and a column down the right.
 *
 * Full width on a phone, where a 400px drawer beside nothing is just a
 * narrower page.
 */
export async function OrderPanel({ closeHref }: { closeHref: string }) {
  const cart = await loadCart();
  const store = storeBySlug(cart.store);

  return (
    <div className="fixed inset-0 z-[80]">
      <Link
        href={closeHref}
        aria-label="Close the basket"
        scroll={false}
        className="absolute inset-0"
        style={{ background: "rgb(8 7 6 / 0.72)" }}
      />

      <aside
        aria-label="Your order"
        className="absolute inset-y-0 right-0 flex w-full max-w-[430px] flex-col border-l shadow-[-40px_0_80px_-30px_#000]"
        style={{ borderColor: "var(--line-strong)", background: "var(--bg-panel)" }}
      >
        <header
          className="flex shrink-0 items-start justify-between gap-4 border-b px-5 py-4"
          style={{ borderColor: "var(--line)" }}
        >
          <div className="min-w-0">
            <h2 className="kuro-serif text-[24px] leading-none">Your order</h2>
            <p className="mt-1.5 text-[12.5px]" style={{ color: "var(--muted)" }}>
              Collecting from {store.name} · {store.street}
            </p>
          </div>
          <Link
            href={closeHref}
            scroll={false}
            aria-label="Close"
            className="grid size-9 shrink-0 place-items-center rounded-full border"
            style={{ borderColor: "var(--line-strong)", color: "var(--muted)" }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="size-4">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </Link>
        </header>

        <OrderSummary cart={cart} />
      </aside>
    </div>
  );
}
