import Link from "next/link";
import { OrderCard, type KitchenOrder } from "./OrderCard";
import { storeBySlug, type Store, type StoreSlug } from "@/lib/stores";
import { serviceDayOf } from "@/lib/hours";

/**
 * The live queue, as three columns.
 *
 * Rendered on two screens that are deliberately not the same thing. The
 * tablet on the counter shows this and nothing else: no prices, no takings,
 * no other shop. The manager's copy shows it inside the back office, with
 * the rail still down the side, because he is checking on the night rather
 * than working it — and losing every other link the moment he looks at the
 * orders is what sent him back through the menu to get anywhere.
 *
 * So the difference between the two is a handful of props, not a second copy
 * of the columns. `basePath` is the one that matters: the shop switcher has
 * to come back to the screen it was pressed on.
 */
export function OrderQueue({
  tickets,
  store,
  pinned,
  switchableShops,
  basePath,
  footnote,
  action,
}: {
  tickets: KitchenOrder[];
  store: Store;
  /** True for a staff login, which has no other shop to switch to. */
  pinned: boolean;
  /**
   * The shops worth switching between: the ones this system takes orders
   * for. Not every shop in stores.ts — two of them hand their customers
   * to their own ordering page, so their queue here can never hold
   * anything and a pill for it is a dead end.
   */
  switchableShops: StoreSlug[];
  /** Where the shop switcher points — this screen, with a different shop. */
  basePath: string;
  footnote: string;
  /** Sign out on the shop tablet; nothing in the back office, which has its own. */
  action?: React.ReactNode;
}) {
  const neu = tickets.filter((t) => t.status === "PAID");
  const cooking = tickets.filter((t) => t.status === "CONFIRMED" || t.status === "PREPARING");
  const waiting = tickets.filter((t) => t.status === "READY");

  return (
    <>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-none">{store.name}</h1>
          <p className="mt-1.5 text-[14px]" style={{ color: "var(--muted)" }}>
            Trading day {serviceDayOf()} · {tickets.length} order
            {tickets.length === 1 ? "" : "s"} on the floor
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Only a manager or the owner sees a way to another shop — a
              staff login has nowhere to switch to — and only when there is
              more than one shop taking orders. With a single shop live the
              row is one pill that is already selected, which is furniture
              pretending to be a control. */}
          {!pinned &&
            switchableShops.length > 1 &&
            switchableShops.map(storeBySlug).map((s) => (
              <Link
                key={s.slug}
                href={`${basePath}?shop=${s.slug}`}
                className="rounded-full border px-3.5 py-2 text-[13px] font-semibold"
                style={{
                  borderColor: s.slug === store.slug ? "var(--accent)" : "var(--line)",
                  background: s.slug === store.slug ? "rgb(226 58 47 / 0.12)" : "transparent",
                }}
              >
                {s.name}
              </Link>
            ))}
          {action}
        </div>
      </header>

      {tickets.length === 0 ? (
        <p
          className="rounded-2xl border p-8 text-center text-[16px]"
          style={{ borderColor: "var(--line)", color: "var(--muted)" }}
        >
          Nothing waiting. New orders appear here on their own.
        </p>
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          <Column title="New" count={neu.length} orders={neu} />
          <Column title="Cooking" count={cooking.length} orders={cooking} />
          <Column title="On the counter" count={waiting.length} orders={waiting} />
        </div>
      )}

      <p className="mt-6 text-[13px]" style={{ color: "var(--muted-dim)" }}>
        {footnote}
      </p>
    </>
  );
}

function Column({
  title,
  count,
  orders,
}: {
  title: string;
  count: number;
  orders: KitchenOrder[];
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2
        className="text-[15px] font-bold tracking-wide uppercase"
        style={{ color: "var(--muted)" }}
      >
        {title} {count > 0 && `(${count})`}
      </h2>
      {orders.length === 0 ? (
        <p
          className="rounded-xl border border-dashed p-4 text-[14px]"
          style={{ borderColor: "var(--line)", color: "var(--muted-dim)" }}
        >
          &mdash;
        </p>
      ) : (
        orders.map((o) => <OrderCard key={o.id} order={o} />)
      )}
    </section>
  );
}
