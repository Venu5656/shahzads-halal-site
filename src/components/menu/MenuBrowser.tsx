"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatCents } from "@/lib/money";
import { hasPriceRange, isSoldOut, startingPriceCents } from "@/lib/menu/pricing";
import { cutoutShadow } from "@/lib/menu/images";
import { ItemDetail, type DetailItem } from "./ItemDetail";
import type { Store } from "@/lib/stores";
import { ItemDialog } from "./ItemDialog";

export type BrowserCategory = { id: string; name: string; slug: string; items: DetailItem[] };

/**
 * Sides, sweets, drinks and sauces are things you add to an order, not things
 * you come in for. They get a compact row instead of a full card: a $1.99 pita
 * has no business taking the same space as a $13.99 platter, and the flat, wide
 * cutouts these items use only fill about half of a tall photo box — so in a
 * full card they read as stranded rather than appetising.
 */
const ADD_ON_CATEGORIES = new Set(["sides", "desserts-and-sweets", "beverages"]);

/**
 * The menu: filter by category, search, and open an item to configure it.
 *
 * On a wide screen an item opens in a dialog so the menu stays behind it; on a
 * phone the card is a plain link to the item's own page, which is easier to
 * scroll and gives the back button something to do. The dialog and the page
 * render the same <ItemDetail>, so a dish reads identically either way.
 */
export function MenuBrowser({
  categories,
  store,
  mode,
  takesOrders,
}: {
  categories: BrowserCategory[];
  /** The shop the customer chose, read on the server so the order links are right in the markup. */
  store: Store;
  /**
   * Collecting or having it delivered, read on the server. It has to be
   * handed down rather than read here: this is a client component, the cookie
   * is httpOnly, and a dialog that decided after hydration would flash the
   * wrong buttons at somebody who is already tapping.
   */
  mode: "takeout" | "delivery" | null;
  /** False while this shop still hands its orders to its own page. */
  takesOrders: boolean;
}) {
  const router = useRouter();
  /*
   * One section at a time, and no "All".
   *
   * "All" put fifty-six dishes on one page and a tenth pill in a bar that
   * already wrapped to four rows on a phone. Nobody reads a menu that way;
   * they come for a platter or they come for a gyro. The first section is
   * where the menu opens, which is the one the shop is known for.
   *
   * Search is the thing "All" was really being used for, so searching now
   * ignores the section entirely — see `results`.
   */
  const [activeCategory, setActiveCategory] = useState<string>(
    () => categories[0]?.slug ?? "",
  );
  const [query, setQuery] = useState("");
  const [openItem, setOpenItem] = useState<DetailItem | null>(null);

  const allItems = useMemo(
    () => categories.flatMap((category) => category.items.map((item) => ({ item, category }))),
    [categories],
  );

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();

    // A search looks at the whole menu. Scoping it to the open section would
    // mean typing "falafel" while Gyros is showing and being told there is
    // no falafel, which there is — in three other sections.
    if (needle) {
      return allItems.filter(
        ({ item, category }) =>
          item.name.toLowerCase().includes(needle) ||
          item.description.toLowerCase().includes(needle) ||
          category.name.toLowerCase().includes(needle),
      );
    }

    return allItems.filter(({ category }) => category.slug === activeCategory);
  }, [allItems, activeCategory, query]);

  // Mains keep their place in menu order; the add-ons fall to the bottom of
  // whatever is on screen, which is where you decide on them anyway.
  const [mains, addOns] = useMemo(() => {
    const mains: typeof results = [];
    const addOns: typeof results = [];
    for (const row of results) {
      (ADD_ON_CATEGORIES.has(row.category.slug) ? addOns : mains).push(row);
    }
    return [mains, addOns];
  }, [results]);

  const openOnDesktop = (item: DetailItem) => {
    // Coarse pointers get the full page; fine pointers get the dialog.
    if (window.matchMedia("(min-width: 900px)").matches) {
      setOpenItem(item);
    } else {
      router.push(`/menu/${item.slug}`);
    }
  };

  return (
    <>
      <div className="mb-8 flex flex-col gap-5">
        <label className="relative block">
          <span className="sr-only">Search the menu</span>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-5 size-5 -translate-y-1/2 text-muted"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search — gyro, wings, falafel…"
            className="h-14 w-full rounded-full border border-line bg-card pl-13 pr-5 text-[17px] text-cream outline-none transition-[border-color,box-shadow] duration-300 placeholder:text-muted/60 focus:border-gold focus:shadow-[0_0_0_4px_rgb(245_181_61/0.15)]"
          />
        </label>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Menu categories">
          {categories.map((category) => (
            <Tab
              key={category.id}
              active={activeCategory === category.slug}
              onClick={() => setActiveCategory(category.slug)}
              label={category.name}
              count={category.items.length}
            />
          ))}
        </div>
      </div>

      {results.length === 0 ? (
        <p className="py-16 text-center text-[17px] text-muted">
          Nothing matches “{query}”. Try “gyro”, “rice” or “fries”.
        </p>
      ) : (
        <div className="flex flex-col gap-14">
          {/* Two across on a phone.
           *
           * One card per row meant roughly ten thousand pixels of scroll to
           * reach the sides, and a menu you have to scroll that far through
           * is one people give up on, ordering the same thing as last time.
           * Two columns halves it; the card shrinks its type and padding to
           * suit rather than being squeezed into the space. */}
          {mains.length ? (
            <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
              {mains.map(({ item, category }) => (
                <li key={item.id}>
                  <ItemCard
                    item={item}
                    categoryName={category.name}
                    onOpen={() => openOnDesktop(item)}
                  />
                </li>
              ))}
            </ul>
          ) : null}

          {addOns.length ? (
            <section>
              {/* Only worth a heading when there is something above it. */}
              {mains.length ? (
                <h2 className="mb-5 font-display text-[26px] leading-none">
                  Add to your order
                </h2>
              ) : null}
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {addOns.map(({ item, category }) => (
                  <li key={item.id}>
                    <AddOnRow
                      item={item}
                      categoryName={category.name}
                      onOpen={() => openOnDesktop(item)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}

      <ItemDialog item={openItem} onClose={() => setOpenItem(null)}>
        {openItem ? (
          <ItemDetail item={openItem} store={store} mode={mode} takesOrders={takesOrders} />
        ) : null}
      </ItemDialog>
    </>
  );
}

function Tab({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={[
        "rounded-full border px-5 py-3 text-[15px] font-bold transition-all duration-300",
        active
          ? "border-cream bg-cream text-ink"
          : "border-line text-muted hover:border-line-strong hover:text-cream",
      ].join(" ")}
    >
      {label}
      <sup className="ml-1.5 text-[11px] opacity-60">{count}</sup>
    </button>
  );
}

/** What the price reads as before any options are picked. */
function Price({ item }: { item: DetailItem }) {
  const from = startingPriceCents(item);
  if (from === null) return <span className="text-muted">Ask in store</span>;
  return (
    <>
      {hasPriceRange(item) ? (
        <span className="text-[13px] font-medium text-muted">from </span>
      ) : null}
      {formatCents(from)}
    </>
  );
}

function ItemCard({
  item,
  categoryName,
  onOpen,
}: {
  item: DetailItem;
  categoryName: string;
  onOpen: () => void;
}) {
  const soldOut = isSoldOut(item);
  const from = startingPriceCents(item);

  return (
    <article
      className={[
        "group relative flex h-full flex-col overflow-hidden rounded-[22px] border border-line bg-card transition-[border-color,box-shadow,transform] duration-500",
        soldOut ? "opacity-60" : "hover:-translate-y-1 hover:border-gold/35 hover:shadow-[0_30px_60px_-30px_#000]",
      ].join(" ")}
    >
      {/* No clipping here — the article already rounds and clips, and the food's
          shadow needs room to fall on the card. */}
      <div className="relative aspect-[4/3]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.imagePath}
          alt=""
          loading="lazy"
          className={[
            "size-full object-contain p-2.5 transition-transform duration-700 sm:p-4",
            cutoutShadow(item.imagePath, "md"),
            soldOut ? "grayscale" : "group-hover:scale-105",
          ].join(" ")}
        />
        <div className="absolute top-3 left-3 flex gap-1.5">
          {soldOut ? (
            <span className="rounded-full bg-ink/85 px-2.5 py-1 text-[9.5px] font-black tracking-[0.06em] uppercase text-brand-2 backdrop-blur-sm sm:px-3 sm:py-1.5 sm:text-[11px]">
              Sold out
            </span>
          ) : null}
          {!soldOut && item.badge ? (
            <span className="rounded-full bg-gold px-2.5 py-1 text-[9.5px] font-black tracking-[0.06em] uppercase text-ink sm:px-3 sm:py-1.5 sm:text-[11px]">
              {item.badge}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-3.5 sm:p-5">
        {/* The section it came from, above the name.
            This used to be load-bearing: the menu was built from the printed
            board, where a gyro was listed as just "Chicken", so the section
            was the only thing telling a card apart from the platter of the
            same meat. The names carry their own ending now ("Chicken Gyro"),
            so this is no longer the only signal — but it stays, because it is
            also how somebody scanning a long section knows where they are. */}
        <p className="mb-1 text-[10px] font-bold tracking-[0.14em] uppercase text-gold sm:text-[12px] sm:tracking-[0.16em]">
          {categoryName}
        </p>
        <h3 className="font-display text-[19px] leading-[1.05] sm:text-[27px] sm:leading-none">
          {item.name}
        </h3>
        <p className="mt-1.5 mb-3 line-clamp-2 flex-1 text-[12.5px] leading-snug text-muted sm:mt-2 sm:mb-4 sm:text-[15px]">
          {item.description}
        </p>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[15px] font-bold sm:text-[18px]">
            <Price item={item} />
          </span>

          <button
            type="button"
            onClick={onOpen}
            disabled={soldOut || from === null}
            className="rounded-full bg-brand px-3.5 py-2 text-[13px] font-bold text-white transition-[transform,background-color] duration-300 hover:scale-[1.03] disabled:cursor-not-allowed disabled:bg-cream/10 disabled:text-muted sm:px-5 sm:py-2.5 sm:text-[15px]"
          >
            <span className="absolute inset-0" aria-hidden="true" />
            {soldOut ? "Sold out" : from === null ? "Ask in store" : "Add"}
            <span className="sr-only"> {item.name} from {categoryName}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * A side, a sweet, a drink or a sauce: thumbnail, name, price, add. Same click
 * target and same dialog as a full card — only the footprint is smaller.
 */
function AddOnRow({
  item,
  categoryName,
  onOpen,
}: {
  item: DetailItem;
  categoryName: string;
  onOpen: () => void;
}) {
  const soldOut = isSoldOut(item);
  const from = startingPriceCents(item);

  return (
    <article
      className={[
        "group relative flex h-full items-center gap-4 rounded-2xl border border-line bg-card p-3 transition-[border-color,background-color] duration-300",
        soldOut ? "opacity-60" : "hover:border-gold/35 hover:bg-cream/[0.03]",
      ].join(" ")}
    >
      <div className="grid size-[76px] shrink-0 place-items-center rounded-xl bg-cream/[0.04]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.imagePath}
          alt=""
          loading="lazy"
          className={[
            "size-full object-contain p-1.5 transition-transform duration-500",
            cutoutShadow(item.imagePath, "sm"),
            soldOut ? "grayscale" : "group-hover:scale-[1.07]",
          ].join(" ")}
        />
      </div>

      <div className="min-w-0 flex-1">
        <h3 className="font-display text-[21px] leading-none">
          {item.name}
        </h3>
        <p className="mt-1.5 line-clamp-2 text-[13.5px] leading-snug text-muted">
          {item.description}
        </p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-2 pl-1">
        <span className="text-[16px] font-bold whitespace-nowrap">
          <Price item={item} />
        </span>
        <button
          type="button"
          onClick={onOpen}
          disabled={soldOut || from === null}
          className="rounded-full border border-line-strong px-4 py-1.5 text-[14px] font-bold text-cream transition-colors duration-300 hover:border-brand hover:bg-brand hover:text-white disabled:cursor-not-allowed disabled:border-line disabled:bg-transparent disabled:text-muted"
        >
          <span className="absolute inset-0" aria-hidden="true" />
          {soldOut ? "Sold out" : from === null ? "Ask" : "Add"}
          <span className="sr-only"> {item.name} from {categoryName}</span>
        </button>
      </div>
    </article>
  );
}
