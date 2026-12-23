import { prettyPhone } from "@/lib/stores";

/**
 * The way back to delivery, for somebody who said collection.
 *
 * Choosing collection used to be a one-way door. The panel asks takeout
 * or delivery once, writes the answer to a cookie, and from then on the
 * header shows a basket — and there was no control anywhere on the site
 * that turned it back. A customer who tapped the wrong one, or whose
 * plans changed between lunch and midnight, had the phone or nothing.
 *
 * So this sits on the home page whatever they chose, and the menu
 * carries the same link. It is deliberately not a "switch to delivery"
 * toggle: a toggle would have to decide what happens to a basket they
 * have already filled, and silently throwing that away to honour a tap
 * is a worse bug than the one being fixed. This just takes them to the
 * shop's delivery ordering, basket untouched behind them.
 *
 * **It never names the courier.** The ordering page is Shahzad's own and
 * carries no third-party branding — see src/lib/ordering.ts — and the
 * customer should not be able to tell they have gone anywhere. "Order
 * delivery" is the whole promise.
 */
export function DeliveryStage({
  shopName,
  /** The shop's delivery ordering link, or null when it would not build. */
  href,
  /** Rung instead when there is no link — never a button that goes nowhere. */
  tel,
}: {
  shopName: string;
  href: string | null;
  tel: string;
}) {
  return (
    <section id="delivery" aria-label="Delivery" className="px-6 py-20 sm:px-10">
      <div
        className="mx-auto flex max-w-[1320px] flex-col items-start gap-7 rounded-[28px] border px-7 py-11 sm:px-12 md:flex-row md:items-center md:justify-between"
        style={{ borderColor: "var(--line-strong)", background: "var(--bg-panel)" }}
      >
        <div className="max-w-[46ch]">
          <p className="kuro-label kuro-label-accent">Not coming to us?</p>
          <h2 className="kuro-serif mt-4 text-[clamp(30px,4vw,46px)] leading-[1.05]">
            Have it brought to you.
          </h2>
          <p className="mt-4 text-[16px] leading-relaxed" style={{ color: "var(--muted)" }}>
            The same food off the same flat-top, from {shopName}, to your door. Collecting instead?
            That button is still at the top — this one is here so you can change your mind.
          </p>
        </div>

        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener"
            className="kuro-cta shrink-0 !px-8 !py-4 !text-[16px]"
          >
            Order delivery
          </a>
        ) : (
          /* The link would not build. A dead button is worse than a phone
             number that works, so this falls back rather than pretending. */
          <a href={`tel:${tel}`} className="kuro-cta shrink-0 !px-8 !py-4 !text-[16px]">
            Call {prettyPhone(tel)}
          </a>
        )}
      </div>
    </section>
  );
}
