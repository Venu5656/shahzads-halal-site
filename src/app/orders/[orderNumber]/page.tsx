import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import "../../kuro.css";
import { KuroHeader } from "@/components/kuro/KuroHeader";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth/dal";
import { formatCents } from "@/lib/money";
import { storeBySlug } from "@/lib/stores";
import { cutoutShadow } from "@/lib/menu/images";
import { PICKUP_LEAD_MINUTES } from "@/lib/hours";
import { stripeConfiguredForStore } from "@/lib/payments/accounts";
import { SimulatePayButton } from "@/components/checkout/SimulatePayButton";
import { OrderSummaryTable } from "@/components/order/OrderSummaryTable";
import { DetailRows } from "@/components/order/Rows";
import { ProgressRing, atShopClock } from "@/components/order/ProgressRing";
import { PaymentCountdown } from "@/components/order/PaymentCountdown";
import { StepRail } from "@/components/order/StepRail";
import { LiveOrder } from "@/components/live/LiveOrder";
import { CUSTOMER_REFRESH_MS } from "@/lib/live";
import { orderVersion } from "@/lib/orders/pulse";

export const metadata: Metadata = {
  title: "Your order · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/** The four states a customer cares about, in order. */
const STEPS = [
  {
    key: "PAID",
    short: "Confirmed",
    label: "Sent to the kitchen",
    blurb: "They have it. Waiting for them to start.",
  },
  {
    key: "CONFIRMED",
    short: "Being made",
    label: "Being made",
    blurb: `About ${PICKUP_LEAD_MINUTES} minutes from when they started.`,
  },
  {
    key: "READY",
    short: "Ready",
    label: "Ready to collect",
    blurb: "On the counter with your name on it.",
  },
  { key: "PICKED_UP", short: "Collected", label: "Collected", blurb: "Enjoy." },
] as const;

const ORDER_OF: Record<string, number> = {
  PAID: 0,
  CONFIRMED: 1,
  PREPARING: 1,
  READY: 2,
  PICKED_UP: 3,
};

/**
 * Where an order is up to.
 *
 * Built around one question — how long — because that is the only reason
 * this page is ever opened. The ring and the minutes inside it answer it
 * from across a room; the rail underneath says which of four things is
 * happening; everything else on the page is the receipt, in the same shape
 * the basket and the checkout used.
 *
 * Refreshes itself every 20 seconds — see LiveOrder, which is what finally
 * made that true. Email is the only thing that can reach a customer at the
 * moment, texting is deferred, and nobody standing at a counter refreshes
 * their email, so this page has to be the thing that tells them. A poll is
 * crude next to a live connection, but it works on a bad phone signal
 * outside a shop at 2am, which a socket often does not.
 */
export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<{ paid?: string; free?: string; awaiting_stripe?: string }>;
}) {
  const user = await requireUser("/account");
  const { orderNumber } = await params;
  const query = await searchParams;

  const order = await prisma.order.findFirst({
    // Scoped to the asker: an order number is short and guessable, so it is
    // never enough on its own to see somebody's name and phone number.
    where: { orderNumber, userId: user.id },
    select: {
      orderNumber: true,
      status: true,
      updatedAt: true,
      storeSlug: true,
      subtotalCents: true,
      discountCents: true,
      taxCents: true,
      totalCents: true,
      pointsEarned: true,
      customerNote: true,
      createdAt: true,
      confirmedAt: true,
      readyAt: true,
      cancelledAt: true,
      cancelledByName: true,
      expiresAt: true,
      refundedCents: true,
      items: {
        select: {
          nameSnapshot: true,
          quantity: true,
          selectedOptions: true,
          lineTotalCents: true,
          // Null once a dish is deleted from the menu, which is why the name
          // is a snapshot and the picture is not. The row drops to a plain
          // tile rather than a broken image.
          menuItem: { select: { imagePath: true } },
        },
      },
    },
  });
  if (!order) notFound();

  const store = storeBySlug(order.storeSlug);
  /* The shop that took THIS order, not whichever the browser last chose. */
  const cardsLive = stripeConfiguredForStore(order.storeSlug);
  const stage = ORDER_OF[order.status] ?? -1;
  const cancelled = order.status === "CANCELLED" || order.status === "REFUNDED";
  const unpaid = order.status === "PENDING_PAYMENT";
  const step = STEPS[stage];

  /*
   * How far round the ring, and what the number in the middle says.
   *
   * The clock starts when the kitchen CONFIRMS, not when the card clears —
   * a ticket can sit unacknowledged while the payment settles, and counting
   * from the payment would have somebody arriving before anyone has started
   * cooking. Before that there is no honest estimate to give, so the ring
   * sits at a tenth and the middle says what is actually true.
   */
  // One clock reading for the whole render, taken the way every other
  // server page here takes it.
  const now = new Date();
  const readyAt = order.confirmedAt
    ? new Date(order.confirmedAt.getTime() + PICKUP_LEAD_MINUTES * 60_000)
    : null;
  const minutesLeft = readyAt
    ? Math.max(0, Math.round((readyAt.getTime() - now.getTime()) / 60_000))
    : null;

  let fraction = 0.08;
  let headline = "Sent";
  let caption = "To the kitchen";

  if (stage >= 3) {
    fraction = 1;
    headline = "Collected";
    caption = "Thanks";
  } else if (stage === 2) {
    fraction = 1;
    headline = "Ready";
    caption = "Come and get it";
  } else if (stage === 1 && order.confirmedAt) {
    const elapsed = now.getTime() - order.confirmedAt.getTime();
    fraction = Math.min(0.95, 0.15 + (elapsed / (PICKUP_LEAD_MINUTES * 60_000)) * 0.8);
    headline = minutesLeft && minutesLeft > 0 ? `${minutesLeft} min` : "Nearly";
    caption = minutesLeft && minutesLeft > 0 ? "Until it's ready" : "Any minute now";
  }

  const live = !cancelled && !unpaid;

  return (
    <>
      <KuroHeader showStorePicker={false} />
      <main className="mx-auto w-full max-w-[560px] px-5 pb-24">
        {/*
          * Only while there is something left to change.
          *
          * This was a <meta http-equiv="refresh">, which reloaded the whole
          * page every twenty seconds: a white flash, the scroll thrown back
          * to the top, and the countdown restarting — every twenty seconds,
          * while somebody stood in a shop watching it. LiveOrder asks a few
          * bytes whether anything moved and only re-renders when it has, so
          * the ring and the rail change under their thumb and nothing else
          * does.
          */}
        {live && order.status !== "PICKED_UP" && (
          <LiveOrder
            orderNumber={order.orderNumber}
            version={orderVersion(order.status, order.updatedAt)}
            intervalMs={CUSTOMER_REFRESH_MS}
          />
        )}

        <p className="kuro-label kuro-label-accent">Your order</p>
        <h1 className="kuro-serif mt-2.5 text-[34px] leading-none">{order.orderNumber}</h1>

        {query.free && (
          <p
            className="mt-4 rounded-xl px-4 py-3 text-[14.5px]"
            style={{ background: "rgb(226 58 47 / 0.12)" }}
          >
            Your reward covered the whole order — there was nothing to pay.
          </p>
        )}

        {cancelled ? (
          <div
            className="mt-6 rounded-3xl border p-5"
            style={{ borderColor: "var(--accent)", background: "rgb(226 58 47 / 0.07)" }}
          >
            <p className="text-[18px] font-bold">This order was cancelled</p>
            <p className="mt-1.5 text-[14.5px]" style={{ color: "var(--muted)" }}>
              {order.cancelledByName
                ? "Something in it had run out, so the shop cancelled it."
                : "This order was cancelled."}{" "}
              {order.refundedCents > 0
                ? `${formatCents(order.refundedCents)} has been refunded — it takes 5 to 10 days to reach your card.`
                : "Your refund is being dealt with. Any points you used have already gone back."}
            </p>
            <Link href="/menu" className="kuro-cta mt-4 !px-6 !py-3 !text-[14px]">
              Order again
            </Link>
          </div>
        ) : unpaid ? (
          <div
            className="mt-6 rounded-3xl border p-5"
            style={{ borderColor: "var(--line-strong)" }}
          >
            <p className="text-[18px] font-bold">Not paid for yet</p>
            <p className="mt-1.5 text-[14.5px]" style={{ color: "var(--muted)" }}>
              {cardsLive
                ? "The payment did not go through. Nothing has been charged — try again from your basket."
                : "Card payments are not connected yet, so this order is sitting unpaid."}
            </p>

            {/* The clock the sweep runs on, shown rather than sprung. */}
            {order.expiresAt && (
              <div className="mt-3">
                <PaymentCountdown expiresAt={order.expiresAt.toISOString()} />
              </div>
            )}
            {!cardsLive && process.env.NODE_ENV !== "production" && (
              <SimulatePayButton orderNumber={order.orderNumber} />
            )}
          </div>
        ) : (
          <>
            {/* The one thing somebody opened this page to find out. */}
            <div
              className="mt-6 flex flex-col items-center rounded-3xl border px-5 py-7"
              style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.035)" }}
            >
              <ProgressRing fraction={fraction} headline={headline} caption={caption} />
              {step ? (
                <p className="mt-5 text-center text-[14.5px]" style={{ color: "var(--muted)" }}>
                  <strong style={{ color: "var(--ink)" }}>{step.label}.</strong> {step.blurb}
                </p>
              ) : null}
            </div>

            {/* Lifted out of the card so the dots sit level with the page,
                rather than in a box of their own. */}
            <div className="mt-5">
              <StepRail steps={STEPS} stage={stage} />
            </div>
          </>
        )}

        {/* ------------------------------------------------- the receipt */}
        <h2 className="kuro-serif mt-9 mb-3.5 text-[21px] leading-none">Order summary</h2>

        <div
          className="overflow-hidden rounded-3xl border"
          style={{ borderColor: "var(--line)", background: "var(--bg-panel)" }}
        >
          <ul className="flex flex-col gap-3 px-5 py-4">
            {order.items.map((item, i) => {
              const picked = Array.isArray(item.selectedOptions)
                ? (item.selectedOptions as { optionName?: string }[])
                    .map((s) => s?.optionName)
                    .filter(Boolean)
                : [];
              return (
                <li key={i} className="flex items-start gap-3">
                  {item.menuItem?.imagePath ? (
                    <div
                      className="grid size-[46px] shrink-0 place-items-center rounded-lg"
                      style={{ background: "rgb(242 236 228 / 0.05)" }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.menuItem.imagePath}
                        alt=""
                        className={`size-full object-contain p-0.5 ${cutoutShadow(item.menuItem.imagePath, "sm")}`}
                      />
                    </div>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] leading-tight font-semibold">
                      <span style={{ color: "var(--muted)" }}>{item.quantity}×</span>{" "}
                      {item.nameSnapshot}
                    </p>
                    {picked.length > 0 && (
                      <p className="mt-1 text-[13px] leading-snug" style={{ color: "var(--muted)" }}>
                        {picked.join(" · ")}
                      </p>
                    )}
                  </div>
                  <p className="shrink-0 text-[14.5px] font-semibold tabular-nums">
                    {formatCents(item.lineTotalCents)}
                  </p>
                </li>
              );
            })}
          </ul>

          {order.customerNote && (
            <p
              className="border-t px-5 py-3 text-[13.5px] italic"
              style={{ borderColor: "var(--line)", color: "var(--muted)" }}
            >
              &ldquo;{order.customerNote}&rdquo;
            </p>
          )}

          <div className="border-t px-5 py-4" style={{ borderColor: "var(--line)" }}>
            <OrderSummaryTable
              figures={{
                subtotalCents: order.subtotalCents,
                discountCents: order.discountCents,
                // Orders fold any goodwill into the discount when they are
                // written, so there is no separate figure to show here.
                goodwillCents: 0,
                taxCents: order.taxCents,
                totalCents: order.totalCents,
                isFree: order.totalCents === 0,
              }}
              totalLabel="Paid"
            />
          </div>
        </div>

        <div className="mt-5">
          <DetailRows
            rows={[
              { label: "Order ID", value: order.orderNumber },
              {
                label: "Collecting from",
                value: (
                  <>
                    {store.name}
                    <span className="block font-normal" style={{ color: "var(--muted)" }}>
                      {store.street}, {store.city}
                    </span>
                  </>
                ),
              },
              {
                label: stage >= 2 ? "Ready since" : "Ready by",
                value:
                  stage >= 2 && order.readyAt
                    ? atShopClock(order.readyAt)
                    : readyAt
                      ? `Today · ${atShopClock(readyAt)}`
                      : "Once the kitchen starts",
              },
              ...(order.pointsEarned > 0
                ? [{ label: "Points earned", value: `${order.pointsEarned}` }]
                : []),
            ]}
          />
        </div>

        {store.phone ? (
          <p className="mt-5 text-center text-[13.5px]" style={{ color: "var(--muted)" }}>
            Something wrong?{" "}
            <a href={`tel:${store.phone}`} className="underline underline-offset-4">
              Call {store.name}
            </a>
          </p>
        ) : null}
      </main>
    </>
  );
}
