import type { Metadata } from "next";
import Link from "next/link";
import "../kuro.css";
import { KuroHeader } from "@/components/kuro/KuroHeader";
import { prisma } from "@/lib/db";
import { logout } from "@/lib/auth/actions";
import { requireUser } from "@/lib/auth/dal";
import { formatCents } from "@/lib/money";
import { prettyPhone, storeBySlug } from "@/lib/stores";
import { DetailRows } from "@/components/order/Rows";
import { RewardMeter } from "@/components/order/RewardMeter";
import { pointsOutOf } from "@/lib/loyalty/words";
import {
  MIN_REDEEM_SUBTOTAL_CENTS,
  REDEEM_THRESHOLD_POINTS,
  rewardValueCents,
} from "@/lib/loyalty/rules";

export const metadata: Metadata = {
  title: "Your account · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const STATUS_WORDS: Record<string, string> = {
  PENDING_PAYMENT: "Not paid",
  PAID: "Sent to the kitchen",
  CONFIRMED: "Being made",
  PREPARING: "Being made",
  READY: "Ready to collect",
  PICKED_UP: "Collected",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};

/**
 * The customer's own page.
 *
 * Built around a card, because that is the thing it replaces. Every shop on
 * the avenue hands out a paper loyalty card with a name written on it and a
 * row of stamps, and the reason people keep them in a wallet is that the
 * progress is a physical object. A balance printed as a number in a list is
 * not that. So the top of this page is a card with their name on it, their
 * points as thirteen out of a hundred, and a bar — and everything else,
 * their details and every order they have placed, is underneath it.
 *
 * The rewards wording never lies by omission. A balance below the threshold
 * is shown as distance travelled, never as "$4 available": money that looks
 * spendable and is refused at the till reads as a broken site, and a carried
 * remainder is below the threshold by definition.
 */
export default async function AccountPage() {
  const user = await requireUser("/account");

  const [orders, ledger] = await Promise.all([
    prisma.order.findMany({
      where: { userId: user.id, status: { not: "PENDING_PAYMENT" } },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        storeSlug: true,
        totalCents: true,
        discountCents: true,
        pointsEarned: true,
        createdAt: true,
        items: { select: { nameSnapshot: true, quantity: true } },
      },
    }),
    prisma.loyaltyEvent.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        kind: true,
        points: true,
        balanceAfter: true,
        reason: true,
        createdAt: true,
      },
    }),
  ]);

  const balance = user.pointsBalance;
  const unlocked = balance >= REDEEM_THRESHOLD_POINTS;
  const firstName = user.name.trim().split(/\s+/)[0] ?? user.name;

  const day = (at: Date) =>
    at.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "America/New_York",
    });

  return (
    <>
      <KuroHeader showStorePicker={false} />
      <main className="mx-auto w-full max-w-[560px] px-5 pt-2 pb-20">
        {/* ---------------------------------------------------- the card */}
        <section
          className="relative overflow-hidden rounded-3xl border p-5"
          style={{
            borderColor: unlocked ? "var(--accent)" : "var(--line-strong)",
            background:
              "linear-gradient(145deg, rgb(226 58 47 / 0.14) 0%, rgb(242 236 228 / 0.045) 45%, rgb(242 236 228 / 0.02) 100%)",
          }}
        >
          {/* The shop's mark, bled off the corner the way it is on a real
              card. Decoration, and the only decoration on the page. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/img/logo.png"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute -top-6 -right-7 size-[140px] object-contain opacity-[0.07]"
          />

          <div className="relative">
            <p className="kuro-label kuro-label-accent">Rewards card</p>

            <p className="kuro-serif mt-3 text-[30px] leading-none">{user.name}</p>

            <div className="mt-6 flex items-end justify-between gap-4">
              {/* "13/100" while they are saving up, because the second
                  number is the whole point of the first. Once a reward is
                  unlocked the fraction would start lying — somebody on 200
                  points would read "100/100" beside a $20 pill — so past
                  the line it goes back to being a plain balance. */}
              <p className="text-[40px] leading-none font-bold tabular-nums">
                {unlocked ? balance : pointsOutOf(balance)}
                <span className="ml-2 text-[14px] font-semibold" style={{ color: "var(--muted)" }}>
                  points
                </span>
              </p>
              {unlocked ? (
                <span
                  className="shrink-0 rounded-full px-3.5 py-2 text-[12.5px] font-bold"
                  style={{ background: "var(--accent-ink)", color: "#fff" }}
                >
                  {formatCents(rewardValueCents(balance))} ready
                </span>
              ) : null}
            </div>

            <div className="mt-4">
              <RewardMeter balance={balance} />
            </div>

            {unlocked ? (
              <p className="mt-3 text-[12.5px]" style={{ color: "var(--muted-dim)" }}>
                Use it at checkout on an order of {formatCents(MIN_REDEEM_SUBTOTAL_CENTS)} or more.
                It has to include food — not only drinks or dessert.
              </p>
            ) : null}
          </div>
        </section>

        <div className="mt-4 flex gap-2.5">
          <Link href="/menu" className="kuro-cta flex-1 justify-center !py-3.5 !text-[15px]">
            Start an order
          </Link>
          <form action={logout}>
            <button
              type="submit"
              className="rounded-full border px-5 py-3.5 text-[14px] font-semibold"
              style={{ borderColor: "var(--line-strong)", color: "var(--muted)" }}
            >
              Sign out
            </button>
          </form>
        </div>

        {/* -------------------------------------------------- their details */}
        <h2 className="kuro-serif mt-9 mb-3.5 text-[21px] leading-none">Your details</h2>
        <DetailRows
          rows={[
            { label: "Name", value: user.name },
            { label: "Email", value: user.email },
            ...(user.phone ? [{ label: "Mobile", value: prettyPhone(user.phone) }] : []),
            { label: "Member since", value: day(user.createdAt) },
          ]}
        />

        {/* ---------------------------------------------------- their orders */}
        <h2 className="kuro-serif mt-9 mb-3.5 text-[21px] leading-none">Order history</h2>

        {orders.length === 0 ? (
          <p
            className="rounded-2xl border px-5 py-8 text-center text-[14.5px]"
            style={{ borderColor: "var(--line)", color: "var(--muted)" }}
          >
            Nothing yet.{" "}
            <Link href="/menu" className="underline underline-offset-4" style={{ color: "var(--ink)" }}>
              Have a look at the menu.
            </Link>
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {orders.map((order) => (
              <li key={order.id}>
                <Link
                  href={`/orders/${order.orderNumber}`}
                  className="block rounded-2xl border p-4"
                  style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.035)" }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold">
                        {order.orderNumber}
                        <span className="ml-2 font-normal" style={{ color: "var(--muted)" }}>
                          {storeBySlug(order.storeSlug).name}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[12.5px]" style={{ color: "var(--muted-dim)" }}>
                        {day(order.createdAt)} · {STATUS_WORDS[order.status] ?? order.status}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[15px] font-semibold tabular-nums">
                        {formatCents(order.totalCents)}
                      </p>
                      {order.discountCents > 0 && (
                        <p className="text-[12.5px]" style={{ color: "var(--accent)" }}>
                          −{formatCents(order.discountCents)} reward
                        </p>
                      )}
                      {order.pointsEarned > 0 && (
                        <p className="text-[12.5px]" style={{ color: "var(--muted-dim)" }}>
                          +{order.pointsEarned} pts
                        </p>
                      )}
                    </div>
                  </div>
                  <p
                    className="mt-2 line-clamp-2 text-[13.5px]"
                    style={{ color: "var(--muted)" }}
                  >
                    {order.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {/* --------------------------------------------------- the ledger */}
        {ledger.length > 0 && (
          <>
            <h2 className="kuro-serif mt-9 mb-3.5 text-[21px] leading-none">Points history</h2>
            <DetailRows
              rows={ledger.map((e) => ({
                label: `${day(e.createdAt)}${e.reason ? ` · ${e.reason}` : ""}`,
                value: (
                  <>
                    <span style={{ color: e.points < 0 ? "var(--accent)" : "var(--ink)" }}>
                      {e.points > 0 ? "+" : ""}
                      {e.points}
                    </span>
                    <span className="ml-2 font-normal" style={{ color: "var(--muted-dim)" }}>
                      {e.balanceAfter}
                    </span>
                  </>
                ),
              }))}
            />
          </>
        )}

        <p className="mt-8 text-center text-[12.5px]" style={{ color: "var(--muted-dim)" }}>
          Signed in as {firstName}. Points are earned on collection orders placed here.
        </p>
      </main>
    </>
  );
}
