import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { DEFAULT_STORE, type StoreSlug } from "@/lib/stores";
import type { PricedItem } from "./pricing";

/**
 * Reading the menu.
 *
 * Everything the customer sees comes from here, never from the seed module —
 * so a price edited in the manager area is live immediately. The queries are
 * memoised per request with React's `cache`, so a page that needs the menu
 * twice still makes one round trip.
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

/** Scoped to one shop, so at most one row comes back per item. */
const includeFor = (store: StoreSlug) =>
  ({
    category: { select: { name: true, slug: true } },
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

type ItemRow = Awaited<
  ReturnType<
    typeof prisma.menuItem.findFirstOrThrow<{ include: ReturnType<typeof includeFor> }>
  >
>;

function toView(row: ItemRow): MenuItemView {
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
    categoryName: row.category.name,
    categorySlug: row.category.slug,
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
        })),
      })),
  };
}

/**
 * Every live item, grouped by category, in menu order, priced for one shop.
 *
 * The shop defaults rather than being required, so a caller that genuinely has
 * no shop in hand gets the counter prices instead of a type error — but every
 * page a customer sees passes the shop they chose.
 */
export const getMenu = cache(
  async (store: StoreSlug = DEFAULT_STORE): Promise<MenuCategoryView[]> => {
    const categories = await prisma.category.findMany({
      where: { isActive: true, items: { some: { isActive: true } } },
      orderBy: { sortOrder: "asc" },
      include: {
        items: {
          where: { isActive: true },
          orderBy: { sortOrder: "asc" },
          include: includeFor(store),
        },
      },
    });

    return categories.map((category) => ({
      id: category.id,
      name: category.name,
      slug: category.slug,
      items: category.items.map(toView),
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

export const getMenuItem = cache(
  async (slug: string, store: StoreSlug = DEFAULT_STORE): Promise<MenuItemView | null> => {
    const row = await prisma.menuItem.findFirst({
      where: { slug, isActive: true },
      include: includeFor(store),
    });
    return row ? toView(row) : null;
  },
);

/**
 * The items behind a set of slugs, read fresh and priced for one shop.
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
  return new Map(rows.map((row) => [row.slug, toView(row)]));
}
