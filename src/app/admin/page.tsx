import type { Metadata } from "next";
import Link from "next/link";
import "../kuro.css";
import { KuroHeader } from "@/components/kuro/KuroHeader";
import { PriceForm } from "@/components/admin/PriceForm";
import { StockForm } from "@/components/admin/StockForm";
import { DishForm } from "@/components/admin/DishForm";
import { logout } from "@/lib/auth/actions";
import { STAFF_ROLES, requireRole } from "@/lib/auth/dal";
import { listForManager } from "@/lib/menu/manage";
import { stockModeOf } from "@/lib/menu/stock";
import { STORE_TIME_ZONE } from "@/lib/hours";

export const metadata: Metadata = {
  title: "Manager area · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * The menu manager — the only reason this site has a login.
 *
 * Two controls per dish, because there are exactly two things Shahzad needs to
 * change here: the price, when he changes it on the ordering page too, and
 * whether a dish is on, when the lamb runs out at one in the morning.
 *
 * Nothing else. No dashboard, no charts, no order queue: the orders are not
 * ours to show. A manager screen that mostly shows things you cannot act on is
 * a screen nobody opens, and this one has to be opened in a hurry, one-handed,
 * on a phone behind a counter.
 *
 * The log-out button is here rather than in the site header, because the header
 * is what a customer sees and a customer should never learn this site has a
 * login — but somebody signed in on the shop's shared tablet has to be able to
 * sign out.
 */
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const user = await requireRole(STAFF_ROLES, "/admin");
  const all = await listForManager();
  const now = new Date();

  /*
   * The section filter, kept in the URL rather than in component state.
   *
   * Fifty-six dishes is five or six screens on a phone, and the thing he
   * actually does is edit ONE of them — so reaching Pita Bread meant scrolling
   * past every platter, gyro and sandwich first.
   *
   * It lives in the URL for two reasons. The page stays a server component,
   * with no JavaScript needed to narrow a list. And a price form posts back to
   * the address it was rendered at, so after saving he lands in the same
   * section he was working in rather than back at the top of the menu.
   */
  const chosen = (await searchParams).category ?? "";
  const sections = [...new Map(all.map((i) => [i.categorySlug, i.categoryName])).entries()];
  const active = sections.some(([slug]) => slug === chosen) ? chosen : "";
  const items = active ? all.filter((i) => i.categorySlug === active) : all;

  const byCategory = new Map<string, typeof items>();
  for (const item of items) {
    const list = byCategory.get(item.categoryName) ?? [];
    list.push(item);
    byCategory.set(item.categoryName, list);
  }

  // Counted across the whole menu, never the filtered view: "two dishes are
  // off" has to stay true whichever section he happens to be looking at.
  const offNow = all.filter((item) => stockModeOf(item, now) !== "in-stock");
  const unpriced = all.filter((item) => item.basePriceCents === null);

  const until = (at: Date) =>
    at.toLocaleString("en-US", {
      timeZone: STORE_TIME_ZONE,
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    });

  return (
    <div style={{ background: "var(--bg)", color: "var(--ink)", minHeight: "100vh" }}>
      <KuroHeader />

      <main className="mx-auto max-w-[1100px] px-6 pt-8 pb-24 sm:px-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="kuro-label kuro-label-accent">Manager</p>
            <h1 className="kuro-serif mt-4 text-[clamp(34px,5vw,54px)]">The menu.</h1>
            <p className="mt-4 text-[15.5px]" style={{ color: "var(--muted)" }}>
              Signed in as {user.name}. Prices here are what customers see on this site —
              change them on the ordering page too, or the two will disagree.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/admin/subscribers"
              className="rounded-full border px-5 py-3 text-[14px] font-semibold"
              style={{ borderColor: "var(--line)", color: "var(--muted)" }}
            >
              The list
            </Link>
            <Link
              href="/admin/offers"
              className="rounded-full border px-5 py-3 text-[14px] font-semibold"
              style={{ borderColor: "var(--line-strong)", color: "var(--ink)" }}
            >
              Offers
            </Link>
            <form action={logout}>
              <button
                type="submit"
                className="rounded-full border px-5 py-3 text-[14px] font-semibold"
                style={{ borderColor: "var(--line)", color: "var(--muted)" }}
              >
                Log out
              </button>
            </form>
          </div>
        </div>

        {/* What is wrong right now, before the long list. The two states worth
            being reminded of are a dish that is off and a dish with no price,
            because both of them lose a sale while nobody is looking. */}
        {offNow.length || unpriced.length ? (
          <div
            className="mt-10 rounded-3xl border p-6"
            style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.04)" }}
          >
            {offNow.length ? (
              <>
                <p className="kuro-label kuro-label-accent">Off right now</p>
                <ul className="mt-3 flex flex-col gap-1.5 text-[15px]">
                  {offNow.map((item) => (
                    <li key={item.id}>
                      {item.name} —{" "}
                      <span style={{ color: "var(--muted)" }}>
                        {item.outOfStockUntil
                          ? `back ${until(item.outOfStockUntil)}`
                          : "until you switch it on"}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {unpriced.length ? (
              <p
                className={offNow.length ? "mt-5 text-[15px]" : "text-[15px]"}
                style={{ color: "var(--muted)" }}
              >
                {unpriced.length} {unpriced.length === 1 ? "dish has" : "dishes have"} no price, so
                the menu says &ldquo;ask in store&rdquo;: {unpriced.map((i) => i.name).join(", ")}.
              </p>
            ) : null}
          </div>
        ) : null}

        {/* The section bar.
         *
         * Sticky, because the point is reaching one dish quickly and a bar
         * that scrolls away with the list only helps the first time. It sits
         * under the page header with its own background, so rows passing
         * beneath it do not show through.
         *
         * Counts are on every pill: "Sides 12" tells him what he is about to
         * open, and it is also how he notices a section is shorter than it
         * should be. */}
        <nav
          aria-label="Jump to a section"
          className="sticky top-0 z-20 -mx-6 mt-10 px-6 py-3 sm:-mx-10 sm:px-10"
          style={{ background: "var(--bg)", borderBottom: "1px solid var(--line)" }}
        >
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {[["", "All", all.length] as const, ...sections.map(
              ([slug, name]) => [slug, name, all.filter((i) => i.categorySlug === slug).length] as const,
            )].map(([slug, label, count]) => {
              const on = slug === active;
              return (
                <li key={slug || "all"} className="shrink-0">
                  <Link
                    href={slug ? `/admin?category=${slug}` : "/admin"}
                    aria-current={on ? "true" : undefined}
                    className="flex items-center gap-2 rounded-full border px-4 py-2 text-[14px] whitespace-nowrap"
                    style={{
                      borderColor: on ? "var(--line-strong)" : "var(--line)",
                      background: on ? "var(--bg-panel)" : "transparent",
                      color: on ? "var(--ink)" : "var(--muted)",
                    }}
                  >
                    {label}
                    <span className="text-[12px]" style={{ color: "var(--muted-dim)" }}>
                      {count}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {[...byCategory.entries()].map(([category, group]) => (
          <section key={category} className="mt-10">
            <h2 className="kuro-label kuro-label-accent">{category}</h2>
            <ul className="mt-5 flex flex-col">
              {group.map((item) => {
                const mode = stockModeOf(item, now);
                return (
                  <li
                    key={item.id}
                    className="flex flex-col gap-4 border-t py-6 sm:flex-row sm:items-start sm:justify-between sm:gap-8"
                    style={{ borderColor: "var(--line)" }}
                  >
                    <div className="min-w-0 sm:pt-2.5">
                      <p className="text-[17px] leading-tight">{item.name}</p>
                      <p className="mt-1.5 text-[13px]" style={{ color: "var(--muted-dim)" }}>
                        {mode === "in-stock" ? "On" : "Off"}
                        {item.lastPriceChangeAt
                          ? ` · price last changed ${until(item.lastPriceChangeAt)}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex flex-col gap-4 sm:items-end">
                      <PriceForm itemId={item.id} priceCents={item.basePriceCents} />
                      <StockForm itemId={item.id} mode={mode} />
                      <DishForm
                        itemId={item.id}
                        itemName={item.name}
                        description={item.description}
                        imagePath={item.imagePath}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
}
