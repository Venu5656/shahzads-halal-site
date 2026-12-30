import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";
import { DEFAULT_STORE, type StoreSlug } from "@/lib/stores";
import type { PricedItem } from "./pricing";

/**
 * Reading the menu.
 *
 * Everything the customer sees comes from here, never from the seed module —
 * so a price edited in the manager area is live immediately. Two layers of
 * caching sit in front of the database, and they do different jobs:
 *
 *   * React's `cache` memoises WITHIN one request, so a page that needs the
 *     menu twice still makes one round trip.
 *   * `unstable_cache` memoises ACROSS requests, under the tag that
 *     revalidateMenu busts. This is the one that matters to the bill: a
 *     nested `include` costs one SQL statement per relation level, so
 *     reading the menu is seven operations, and the homepage, the menu and
 *     every dish page each paid them on every view.
 *
 * `unstable_cache` rather than `use cache`, for two reasons that both
 * decide it: `use cache` needs `cacheComponents: true`, which forbids the
 * `runtime` export that the printer's route depends on, and its cache keys
 * include the build id — so every deployment would start with a cold menu.
 * Next's own documentation points non-`fetch` data that must survive a
 * deployment at `unstable_cache`, which is exactly this.
 *
 * Every read takes a SHOP, because the three shops do not charge the same.
 * The shop is applied in one place — toView swaps basePriceCents for that
 * shop's price when it has one — so nothing downstream had to change: the
 * cards, the dish page, "from" pricing and the option arithmetic all go on
 * reading basePriceCents and are simply reading a different number. A dish
 * with no price of its own at that shop keeps the counter price, which is
 * true of most of the menu.
 */

export type MenuItemView = PricedItem & {
  /** Bottled water is the only untaxed thing on this menu. */
  isTaxable: boolean;
  description: string;
  imagePath: string;
  badge: string | null;
  tags: string[];
  categoryName: string;
  categorySlug: string;
};

export type MenuCategoryView = {
  id: string;
  name: string;
  slug: string;
  items: MenuItemView[];
};

/**
 * The option and price shape every read needs, scoped to one shop so at
 * most one price row comes back per item.
 *
 * Split in two because Prisma issues a separate SQL statement per relation
 * level: asking each item for its `category` is a seventh query, and
 * getMenu already STARTED from the categories, so it was fetching rows it
 * was holding. getMenu uses the lean shape and passes the category down;
 * the single-item reads keep it, because for them it is the only way to
 * learn which section a dish is in.
 */
const baseInclude = (store: StoreSlug) =>
  ({
    storePrices: { where: { storeSlug: store }, select: { priceCents: true } },
    optionGroups: {
      orderBy: { sortOrder: "asc" },
      include: {
        optionGroup: {
          include: {
            options: {
              where: { isAvailable: true },
              orderBy: { sortOrder: "asc" },
            },
          },
        },
      },
    },
  }) as const;

/** With the dish's own category, for reads that do not come via a category. */
const includeFor = (store: StoreSlug) =>
  ({ ...baseInclude(store), category: { select: { name: true, slug: true } } }) as const;

type ItemRow = Awaited<
  ReturnType<
    typeof prisma.menuItem.findFirstOrThrow<{ include: ReturnType<typeof baseInclude> }>
  >
>;

type Section = { name: string; slug: string };

function toView(row: ItemRow, category: Section): MenuItemView {
  // The shop's own price where it has one, the counter price otherwise. The
  // include is already scoped to one shop, so there is never a second row to
  // choose between.
  const own = row.storePrices[0]?.priceCents;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    imagePath: row.imagePath,
    basePriceCents: own ?? row.basePriceCents,
    isTaxable: row.isTaxable,
    isAvailable: row.isAvailable,
    outOfStockUntil: row.outOfStockUntil,
    badge: row.badge,
    tags: row.tags,
    categoryName: category.name,
    categorySlug: category.slug,
    optionGroups: row.optionGroups
      .filter((link) => link.optionGroup.isActive)
      .map((link) => ({
        id: link.optionGroup.id,
        slug: link.optionGroup.slug,
        name: link.optionGroup.name,
        minSelect: link.optionGroup.minSelect,
        maxSelect: link.optionGroup.maxSelect,
        options: link.optionGroup.options.map((option) => ({
          id: option.id,
          slug: option.slug,
          name: option.name,
          priceCents: option.priceCents,
          isAvailable: option.isAvailable,
          imagePath: option.imagePath,
        })),
      })),
  };
}

/**
 * The tag revalidateMenu busts. One tag for the whole menu rather than one
 * per dish: every write that moves a price, a name, a photo, the words or
 * the stock state already goes through that one function, and a menu small
 * enough to print on a board is not worth invalidating a dish at a time.
 */
export const MENU_TAG = "menu";

/**
 * How long the menu may be served from cache, and the one number that
 * switches the whole layer off.
 *
 * The end-to-end suite sets this to 0, for the same reason it sets
 * NEXT_PUBLIC_LIVE_REFRESH_MS to 0: a handful of its tests set a dish sold
 * out or unpriced by writing to the database DIRECTLY, behind the app's
 * back, and nothing then busts the tag — so they would read a cached menu
 * and fail for a reason that has nothing to do with what they are testing.
 *
 * That is a fair description of the risk this cache carries in general.
 * Every write the app itself makes goes through revalidateMenu, but
 * `prisma/seed.ts`, `scripts/store-prices.mjs` and any data migration write
 * from outside the server process, where neither updateTag nor this module
 * can reach. After one of those the menu can be up to this long stale, and
 * an hour is the backstop for exactly that case.
 *
 * **Do not count on a deployment to clear it, in either direction.**
 * unstable_cache builds its key from `cb.toString()` — the cached
 * function's own compiled source — plus the key parts and the arguments
 * (see `fixedKey` in next/dist/server/web/spec-extension/unstable-cache.js).
 * There is no build id in it, so nothing guarantees a fresh start; but
 * minified identifiers shift between builds, so in practice a deploy
 * usually does begin cold. Measured once, on 2026-12-29: the migration that
 * renamed the six sauce pots took effect on the live site immediately,
 * with no tag bust and no waiting. Useful, and not a mechanism to rely on —
 * a build that happens to emit this function identically would go on
 * serving the old entry, and nothing would say so.
 *
 * Read at module load, so it cannot be flipped by accident per request.
 */
const CACHE_SECONDS = Number(process.env.MENU_CACHE_SECONDS ?? 3600);

/**
 * What goes INTO the cache, which is not quite what comes out of it.
 *
 * unstable_cache stores its value with `JSON.stringify`, so a Date goes in
 * as an object and comes back as a string — and `outOfStockUntil` is read
 * with `.getTime()` by isSoldOut, which would mean a TypeError on every
 * cache hit and no error at all in development until the first one lands.
 * So the cached shape carries epoch milliseconds and getMenu revives them.
 *
 * It is the ONLY Date on a MenuItemView, which is the only reason this is
 * a two-line transform rather than a serialisation layer.
 */
type StoredItem = Omit<MenuItemView, "outOfStockUntil"> & { outOfStockUntil: number | null };
type StoredCategory = Omit<MenuCategoryView, "items"> & { items: StoredItem[] };

const toStored = (item: MenuItemView): StoredItem => ({
  ...item,
  outOfStockUntil: item.outOfStockUntil?.getTime() ?? null,
});

const revive = (item: StoredItem): MenuItemView => ({
  ...item,
  outOfStockUntil: item.outOfStockUntil === null ? null : new Date(item.outOfStockUntil),
});

/**
 * The six statements, behind the tag.
 *
 * `revalidate` is an hour and the tag is the real mechanism. The tag is
 * what makes an edit land immediately; the hour is insurance against a tag
 * that somehow does not propagate, because a menu stuck on last week's
 * prices is the one failure mode here that costs real money. An hour is
 * long enough that it costs almost nothing — at this shop's traffic it is
 * a couple of dozen refreshes a day — and short enough that nobody is
 * selling at the wrong price for a shift.
 *
 * **A sold-out timer still expires on its own.** What is cached is the
 * `outOfStockUntil` INSTANT, not the verdict; isSoldOut compares it
 * against the clock at render time, outside this cache. So "off tonight"
 * comes back by itself at close, from a cached menu, with no write and no
 * invalidation — which is the whole reason that column is a timestamp.
 */
const readMenu = async (store: StoreSlug): Promise<StoredCategory[]> => {
  const categories = await prisma.category.findMany({
    where: { isActive: true, items: { some: { isActive: true } } },
    orderBy: { sortOrder: "asc" },
    include: {
      items: {
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        include: baseInclude(store),
      },
    },
  });

  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    slug: category.slug,
    items: category.items.map((item) =>
      toStored(toView(item, { name: category.name, slug: category.slug })),
    ),
  }));
};

/** Zero means no cache layer at all, rather than a zero-second one. */
const cachedMenu =
  CACHE_SECONDS > 0
    ? unstable_cache(readMenu, ["menu-by-store"], {
        tags: [MENU_TAG],
        revalidate: CACHE_SECONDS,
      })
    : readMenu;

/**
 * Every live item, grouped by category, in menu order, priced for one shop.
 *
 * The shop defaults rather than being required, so a caller that genuinely has
 * no shop in hand gets the counter prices instead of a type error — but every
 * page a customer sees passes the shop they chose.
 */
export const getMenu = cache(
  async (store: StoreSlug = DEFAULT_STORE): Promise<MenuCategoryView[]> => {
    const categories = await cachedMenu(store);
    return categories.map((category) => ({
      ...category,
      items: category.items.map(revive),
    }));
  },
);

/** Flat list, for anything that needs a lookup by slug. */
export const getMenuItems = cache(
  async (store: StoreSlug = DEFAULT_STORE): Promise<MenuItemView[]> => {
    const menu = await getMenu(store);
    return menu.flatMap((category) => category.items);
  },
);

/** One dish, behind the same tag. Six statements on a miss; see cachedMenu. */
const readItem = async (slug: string, store: StoreSlug): Promise<StoredItem | null> => {
  const row = await prisma.menuItem.findFirst({
    where: { slug, isActive: true },
    include: includeFor(store),
  });
  return row ? toStored(toView(row, row.category)) : null;
};

const cachedItem =
  CACHE_SECONDS > 0
    ? unstable_cache(readItem, ["menu-item-by-slug"], {
        tags: [MENU_TAG],
        revalidate: CACHE_SECONDS,
      })
    : readItem;

export const getMenuItem = cache(
  async (slug: string, store: StoreSlug = DEFAULT_STORE): Promise<MenuItemView | null> => {
    const stored = await cachedItem(slug, store);
    return stored ? revive(stored) : null;
  },
);

/**
 * The items behind a set of slugs, read fresh and priced for one shop.
 *
 * Deliberately NOT cached, unlike the two above. This is what the basket
 * re-prices itself from on every read, and the basket is the surface a
 * customer is about to pay from — the few operations a cache would save
 * here are not worth being the one place that could show a stale price at
 * the moment money moves. The browse paths can afford to be a tag behind;
 * the till cannot.
 */
export async function getPricedItemsBySlug(
  slugs: string[],
  store: StoreSlug = DEFAULT_STORE,
): Promise<Map<string, MenuItemView>> {
  if (!slugs.length) return new Map();
  const rows = await prisma.menuItem.findMany({
    where: { slug: { in: slugs }, isActive: true },
    include: includeFor(store),
  });
  return new Map(rows.map((row) => [row.slug, toView(row, row.category)]));
}
