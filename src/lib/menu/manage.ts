import "server-only";
import { revalidatePath, updateTag } from "next/cache";
import { prisma } from "@/lib/db";
import { requestMeta } from "@/lib/auth/request";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { parseDollarsToCents } from "@/lib/money";
import { STORES, type StoreSlug } from "@/lib/stores";
import { MENU_TAG } from "./queries";
import { stockStateFor, type StockMode } from "./stock";
import { preparePhoto } from "./photo";
import { put } from "@vercel/blob";

/**
 * The manager's two jobs: change a price, and mark something sold out.
 *
 * That is the entire reason this site has a login. Ordering, payment, tracking
 * and support all belong to the delivery platform; what nobody else can do is
 * tell this site's menu that the lamb platter is sixteen dollars now, or that
 * there is no lamb tonight.
 *
 * Every price change writes a PriceChange row in the same transaction as the
 * price itself, so the history cannot drift from the number. The history is the
 * answer to the question Shahzad will actually ask — "when did this go up, and
 * did I change it here or just on the ordering page" — and a column that only
 * holds the current value cannot answer it.
 *
 * Both functions re-check the role for themselves. A server action is a public
 * POST endpoint, and the page having checked is not the action having checked.
 */

export type ManagedItem = {
  id: string;
  name: string;
  slug: string;
  categoryName: string;
  categorySlug: string;
  /** The counter price, and the fallback for any shop without one of its own. */
  basePriceCents: number | null;
  /**
   * Only the shops that charge something different. A shop absent here is on
   * the counter price, which is most of the menu.
   */
  storePrices: Partial<Record<StoreSlug, number>>;
  isAvailable: boolean;
  outOfStockUntil: Date | null;
  lastPriceChangeAt: Date | null;
  description: string;
  imagePath: string;
  /**
   * The choices under this dish, so the manager can switch one off.
   *
   * Empty for most of the menu. It exists for the drinks: one Soda card
   * carries ten cans and one Snapple card seven bottles, and running out of
   * a single flavour is a nightly event. Without this the only lever is
   * switching off every soda, which is a worse lie than the one it fixes.
   */
  flavourGroups: ManagedFlavourGroup[];
};

export type ManagedFlavourGroup = {
  id: string;
  name: string;
  slug: string;
  /** How many OTHER live dishes show this same group — see setOptionStock. */
  sharedWith: number;
  options: { id: string; name: string; isAvailable: boolean }[];
};

/** What a shop actually charges: its own price, or the counter price. */
export function priceAt(item: ManagedItem, store: StoreSlug | null): number | null {
  if (store === null) return item.basePriceCents;
  return item.storePrices[store] ?? item.basePriceCents;
}

/** Every item on the menu, in menu order, with its latest price change. */
export async function listForManager(): Promise<ManagedItem[]> {
  const rows = await prisma.menuItem.findMany({
    where: { isActive: true, category: { isActive: true } },
    orderBy: [{ category: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      slug: true,
      basePriceCents: true,
      isAvailable: true,
      outOfStockUntil: true,
      description: true,
      imagePath: true,
      category: { select: { name: true, slug: true } },
      storePrices: { select: { storeSlug: true, priceCents: true } },
      priceChanges: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
      optionGroups: {
        orderBy: { sortOrder: "asc" },
        select: {
          optionGroup: {
            select: {
              id: true,
              name: true,
              slug: true,
              isActive: true,
              // Every option, not just the available ones: this is the
              // screen where an unavailable one has to be switchable back.
              options: {
                orderBy: { sortOrder: "asc" },
                select: { id: true, name: true, isAvailable: true },
              },
              // What else would be affected by switching one off.
              _count: { select: { items: true } },
            },
          },
        },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    categoryName: row.category.name,
    categorySlug: row.category.slug,
    basePriceCents: row.basePriceCents,
    storePrices: Object.fromEntries(
      row.storePrices.map((p) => [p.storeSlug, p.priceCents]),
    ) as Partial<Record<StoreSlug, number>>,
    isAvailable: row.isAvailable,
    outOfStockUntil: row.outOfStockUntil,
    lastPriceChangeAt: row.priceChanges[0]?.createdAt ?? null,
    description: row.description,
    imagePath: row.imagePath,
    flavourGroups: row.optionGroups
      .map((link) => link.optionGroup)
      .filter((group) => group.isActive && group.options.length > 0)
      .map((group) => ({
        id: group.id,
        name: group.name,
        slug: group.slug,
        // Minus this dish. Zero means switching a flavour off here affects
        // nothing else, which is true of both drinks and is why they are
        // the safe place to have built this.
        sharedWith: Math.max(0, group._count.items - 1),
        options: group.options,
      })),
  }));
}

export type ManageResult = { ok: true; message: string } | { ok: false; error: string };

/**
 * Sets a price, in dollars as typed, for one shop or for all of them.
 *
 * `store` null is the counter price: the number every shop falls back to, and
 * what this did before there were three shops. A slug sets that shop's price
 * alone, which is what the three shops actually need — Sayreville charges
 * $14.00 for Chicken Over Rice and New Brunswick $12.99, and a single column
 * could only ever be right about one of them.
 *
 * An empty box means two different things, and the difference matters:
 *
 *   - on the counter price, "no price", which is a real state. A dish can be
 *     on the board with the price still to be decided and the menu says "ask
 *     in store" rather than inventing a number.
 *   - on a shop, "same as the counter price" — it removes that shop's own
 *     price rather than making the dish unorderable there. Emptying one shop's
 *     box must never be a way to accidentally hide a dish.
 *
 * Neither is how you take something off for the night. That is the sold-out
 * switch.
 */
export async function setPrice(
  itemId: string,
  dollars: string,
  store: StoreSlug | null = null,
): Promise<ManageResult> {
  const user = await requireRole(BACK_OFFICE_ROLES);

  const trimmed = dollars.trim();
  let newPriceCents: number | null = null;
  if (trimmed) {
    try {
      newPriceCents = parseDollarsToCents(trimmed);
    } catch {
      return {
        ok: false,
        error: store
          ? "Type a price like 14.50 — or leave it empty to use the counter price."
          : "Type a price like 14.50 — or leave it empty for no price.",
      };
    }
    // A hundred-dollar gyro is a typo, and a typo on a live menu is a refund
    // argument at the counter. The ceiling is generous and the floor is not
    // zero, because free is better said with a price of nothing at all.
    if (newPriceCents < 50 || newPriceCents > 20_000) {
      return { ok: false, error: "That price looks wrong. Between $0.50 and $200." };
    }
  }

  const item = await prisma.menuItem.findUnique({
    where: { id: itemId },
    select: {
      id: true,
      name: true,
      basePriceCents: true,
      storePrices: store ? { where: { storeSlug: store } } : false,
    },
  });
  if (!item) return { ok: false, error: "That item is no longer on the menu." };

  const where = { storeSlug: store ?? "", menuItemId: item.id };
  const shopName = store ? (STORES.find((s) => s.slug === store)?.name ?? store) : null;
  const oldPriceCents = store
    ? (item.storePrices?.[0]?.priceCents ?? null)
    : item.basePriceCents;

  if (oldPriceCents === newPriceCents) {
    return {
      ok: true,
      message: shopName
        ? `${item.name} is already that price at ${shopName}.`
        : `${item.name} is already that price.`,
    };
  }

  // The price and its history move together, or neither moves. A history that
  // can drift from the number cannot answer the question it exists for.
  await prisma.$transaction([
    store === null
      ? prisma.menuItem.update({ where: { id: item.id }, data: { basePriceCents: newPriceCents } })
      : newPriceCents === null
        ? // Back to the counter price, rather than unpriced at this shop.
          prisma.storePrice.deleteMany({ where })
        : prisma.storePrice.upsert({
            where: { storeSlug_menuItemId: where },
            create: { ...where, priceCents: newPriceCents },
            update: { priceCents: newPriceCents },
          }),
    prisma.priceChange.create({
      data: {
        menuItemId: item.id,
        storeSlug: store,
        oldPriceCents,
        newPriceCents,
        changedById: user.id,
        // Snapshotted, so the history still says who after the account goes.
        changedByName: user.name,
      },
    }),
  ]);

  revalidateMenu();
  if (store !== null) {
    return {
      ok: true,
      message:
        newPriceCents === null
          ? `${item.name} is back on the counter price at ${shopName}.`
          : `${item.name} updated at ${shopName}.`,
    };
  }
  return {
    ok: true,
    message: newPriceCents === null ? `${item.name} has no price now.` : `${item.name} updated.`,
  };
}

/** Marks something off, or back on. */
export async function setStock(itemId: string, mode: StockMode): Promise<ManageResult> {
  const user = await requireRole(BACK_OFFICE_ROLES);
  const meta = await requestMeta();

  const item = await prisma.menuItem.findUnique({
    where: { id: itemId },
    select: { id: true, name: true, isAvailable: true, outOfStockUntil: true },
  });
  if (!item) return { ok: false, error: "That item is no longer on the menu." };

  const next = stockStateFor(mode);

  await prisma.$transaction([
    prisma.menuItem.update({ where: { id: item.id }, data: next }),
    // No dedicated model for this one, so it goes in the general audit log.
    // It matters for the same reason a price change does: "we never marked
    // that sold out" is a claim somebody will make.
    prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: `menu.stock.${mode}`,
        entityType: "MenuItem",
        entityId: item.id,
        oldValue: {
          isAvailable: item.isAvailable,
          outOfStockUntil: item.outOfStockUntil?.toISOString() ?? null,
        },
        newValue: {
          isAvailable: next.isAvailable,
          outOfStockUntil: next.outOfStockUntil?.toISOString() ?? null,
        },
        ipHash: meta.ipHash,
      },
    }),
  ]);

  revalidateMenu();
  return {
    ok: true,
    message: mode === "in-stock" ? `${item.name} is back on.` : `${item.name} is off.`,
  };
}

/**
 * Switches one FLAVOUR off, or back on.
 *
 * The item-level control above answers "is there any soda?". This answers
 * "is there any Dr Pepper?", and until the drinks got a picker there was no
 * way to ask it: Shahzad's only lever was switching off every soda at once,
 * which turns running out of one can into turning away every drink order.
 *
 * It is deliberately a plain on/off with no timer, unlike setStock. A dish
 * runs out mid-service and comes back tomorrow, which is what "off tonight"
 * is for; a flavour runs out because the case is empty and comes back when
 * the delivery does, which is not a time anybody can name at 1 AM. A switch
 * somebody has to remember to flip back is the right trade here, and the
 * manager screen lists what is off so it cannot be forgotten quietly.
 *
 * **Switching a flavour off affects every dish that shows the same group.**
 * For the two drinks that is nothing else — each owns its group outright —
 * but `sauce-choice` is on most of the menu, so the screen says how many
 * other dishes a group reaches before anybody taps it. Enforcing scope here
 * rather than warning would mean per-dish option state, which is a bigger
 * model than this shop needs.
 */
export async function setOptionStock(
  optionId: string,
  available: boolean,
): Promise<ManageResult> {
  const user = await requireRole(BACK_OFFICE_ROLES);
  const meta = await requestMeta();

  const option = await prisma.option.findUnique({
    where: { id: optionId },
    select: {
      id: true,
      name: true,
      isAvailable: true,
      optionGroup: { select: { name: true } },
    },
  });
  if (!option) return { ok: false, error: "That choice is no longer on the menu." };

  // Nothing to write, and nothing to log. Two taps on the same button should
  // not leave two rows saying the same thing happened.
  if (option.isAvailable === available) {
    return { ok: true, message: available ? `${option.name} is on.` : `${option.name} is off.` };
  }

  await prisma.$transaction([
    prisma.option.update({ where: { id: option.id }, data: { isAvailable: available } }),
    prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: `menu.option.${available ? "on" : "off"}`,
        entityType: "Option",
        entityId: option.id,
        oldValue: { name: option.name, isAvailable: option.isAvailable },
        newValue: { name: option.name, isAvailable: available },
        ipHash: meta.ipHash,
      },
    }),
  ]);

  revalidateMenu();
  return {
    ok: true,
    message: available ? `${option.name} is back on.` : `${option.name} is off.`,
  };
}

export const MAX_NAME = 60;
const MIN_NAME = 2;

/**
 * Renames a dish.
 *
 * Added because half the menu was named for its meat alone — the Gyros
 * section listed "Chicken", "Lamb", "Mix Chapli" — which reads correctly
 * on a printed board, where the heading is always a hand's width above the
 * item, and nowhere else. A phone shows a single card from a search
 * result, a shared link, a cart line, an order confirmation or a kitchen
 * ticket, and every one of those shows the name with no section above it.
 * "Mix Chapli" on a ticket does not say which of the two Mix Chaplis it is.
 *
 * A name already taken by another dish is refused rather than allowed. It
 * is the one validation here that is not about length, and it exists for
 * the kitchen rather than the website: two live items reading the same
 * puts two indistinguishable lines on a ticket, and the cook cannot ask
 * the paper which one the customer meant. The check is against live items
 * only — a retired dish keeps its name and a new one may reuse it.
 *
 * The slug is deliberately NOT regenerated. It is in the page URL, in
 * whatever QR codes and shared links exist, and in the blob path of every
 * photograph already uploaded; a rename is the owner fixing how a dish
 * reads, not a request to break its address. So the lamb gyro stays at
 * /menu/lamb-gyro whatever it ends up being called.
 */
export async function setName(itemId: string, text: string): Promise<ManageResult> {
  const user = await requireRole(BACK_OFFICE_ROLES);
  const meta = await requestMeta();

  const next = text.replace(/\s+/g, " ").trim();
  if (next.length < MIN_NAME) {
    return { ok: false, error: "A dish needs a name." };
  }
  if (next.length > MAX_NAME) {
    return { ok: false, error: `That is longer than ${MAX_NAME} characters.` };
  }

  const item = await prisma.menuItem.findUnique({
    where: { id: itemId },
    select: { id: true, name: true },
  });
  if (!item) return { ok: false, error: "That item is no longer on the menu." };
  if (item.name === next) return { ok: true, message: `It is already called that.` };

  const clash = await prisma.menuItem.findFirst({
    where: { name: next, isActive: true, id: { not: item.id } },
    select: { category: { select: { name: true } } },
  });
  if (clash) {
    return {
      ok: false,
      error: `${clash.category.name} already has a dish called that. Two of the same name on a ticket cannot be told apart.`,
    };
  }

  await prisma.$transaction([
    prisma.menuItem.update({ where: { id: item.id }, data: { name: next } }),
    prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "menu.name",
        entityType: "MenuItem",
        entityId: item.id,
        oldValue: { name: item.name },
        newValue: { name: next },
        ipHash: meta.ipHash,
      },
    }),
  ]);

  revalidateMenu();
  return { ok: true, message: `Now called ${next}.` };
}

export const MAX_DESCRIPTION = 300;
const MIN_DESCRIPTION = 10;

/**
 * Rewrites what a dish says it is.
 *
 * Bounded at both ends. Too short and the card has a line of nothing under a
 * name; too long and it pushes the price and the button off a phone screen,
 * which is a layout somebody only discovers after it is live. Three hundred is
 * roughly twice the longest one on the menu today.
 *
 * Newlines are flattened rather than rejected. A phone keyboard offers a
 * return key and the card renders one paragraph, so a description typed across
 * two lines would come out with the break silently ignored — better to make
 * the flattening the actual behaviour than to let the stored text disagree
 * with what everybody can see.
 */
export async function setDescription(itemId: string, text: string): Promise<ManageResult> {
  const user = await requireRole(BACK_OFFICE_ROLES);
  const meta = await requestMeta();

  const next = text.replace(/\s+/g, " ").trim();
  if (next.length < MIN_DESCRIPTION) {
    return { ok: false, error: `Say a little more — at least ${MIN_DESCRIPTION} characters.` };
  }
  if (next.length > MAX_DESCRIPTION) {
    return { ok: false, error: `That is longer than ${MAX_DESCRIPTION} characters.` };
  }

  const item = await prisma.menuItem.findUnique({
    where: { id: itemId },
    select: { id: true, name: true, description: true },
  });
  if (!item) return { ok: false, error: "That item is no longer on the menu." };
  if (item.description === next) return { ok: true, message: `${item.name} already says that.` };

  await prisma.$transaction([
    prisma.menuItem.update({ where: { id: item.id }, data: { description: next } }),
    prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "menu.description",
        entityType: "MenuItem",
        entityId: item.id,
        oldValue: { description: item.description },
        newValue: { description: next },
        ipHash: meta.ipHash,
      },
    }),
  ]);

  revalidateMenu();
  return { ok: true, message: `${item.name} updated.` };
}

/**
 * Replaces a dish's photograph.
 *
 * The committed photographs are files in the repository, which cannot be the
 * answer here: the filesystem a deployed Next app runs on is read-only, and
 * would be thrown away on the next deploy even if it were not. So an uploaded
 * photo goes to blob storage and the item keeps the URL. Nothing on the
 * customer side changes — every component already renders whatever string is
 * in imagePath, whether that is /img/menu/plate/… or a URL.
 *
 * The old path is kept in the audit row rather than deleted. Photographs get
 * replaced by accident, usually with the wrong one, and the question that
 * follows is "what was it before" — which an audit row answers and a deleted
 * file does not.
 */
export async function setPhoto(itemId: string, file: File): Promise<ManageResult> {
  const user = await requireRole(BACK_OFFICE_ROLES);
  const meta = await requestMeta();

  const item = await prisma.menuItem.findUnique({
    where: { id: itemId },
    select: { id: true, name: true, slug: true, imagePath: true },
  });
  if (!item) return { ok: false, error: "That item is no longer on the menu." };

  const prepared = await preparePhoto(file);
  if (!prepared.ok) return { ok: false, error: prepared.error };

  let url: string;
  try {
    // addRandomSuffix, so uploading twice never serves a stale cached copy
    // under a reused name — and so the uploader's own filename, which is
    // attacker-controlled in the general case, is never part of the path.
    const blob = await put(`menu/${item.slug}.webp`, prepared.bytes, {
      access: "public",
      addRandomSuffix: true,
      contentType: "image/webp",
      cacheControlMaxAge: 60 * 60 * 24 * 365,
    });
    url = blob.url;
  } catch {
    return {
      ok: false,
      error: "The photo could not be saved. Try again in a moment.",
    };
  }

  await prisma.$transaction([
    prisma.menuItem.update({ where: { id: item.id }, data: { imagePath: url } }),
    prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "menu.photo",
        entityType: "MenuItem",
        entityId: item.id,
        oldValue: { imagePath: item.imagePath },
        newValue: { imagePath: url, keyed: prepared.keyed },
        ipHash: meta.ipHash,
      },
    }),
  ]);

  revalidateMenu();
  return {
    ok: true,
    message: prepared.keyed
      ? `${item.name} has a new photo, with the background taken out.`
      : `${item.name} has a new photo.`,
  };
}

/**
 * Throws away the cached menu, without changing anything.
 *
 * Every other function in this file revalidates as a side effect of a write,
 * which covers everything Shahzad does through this screen. It does NOT
 * cover a write that happens outside the running server — a migration, a
 * script, somebody with psql open. Those change the database and the cache
 * never hears about it, so the site keeps serving the old menu for up to an
 * hour with nothing on the screen to say so.
 *
 * That is not hypothetical. A migration set Snapple to $3.99 and the page
 * went on saying $1.99; a rebuild did not clear it either, because the cache
 * key is built from the compiled source of the function that reads the menu
 * and that function had not changed. The deploy before it DID appear to
 * clear the cache, which is worse — it means the behaviour cannot be relied
 * on in either direction.
 *
 * So this is the button that makes it a decision rather than a coincidence.
 * It writes nothing and records nothing, because nothing changed: the data
 * was already in the database, and this only stops us lying about it.
 */
export async function refreshMenu(): Promise<ManageResult> {
  await requireRole(BACK_OFFICE_ROLES);
  revalidateMenu();
  return {
    ok: true,
    message: "The menu has been re-read from the database.",
  };
}

/**
 * Both menu routes are force-dynamic, so there is no page cache to clear — but
 * saying so here rather than relying on it means a future decision to cache
 * the menu does not quietly leave a sold-out dish on sale.
 */
function revalidateMenu() {
  /*
   * The data cache first, and it is the one that actually matters now.
   *
   * getMenu and getMenuItem sit behind MENU_TAG because reading the menu
   * is seven SQL statements and every page view was paying them. That
   * makes THIS line the thing standing between a price Shahzad just typed
   * and a customer still being shown the old one — revalidatePath clears
   * the rendered route, which is not the same thing and would leave the
   * cached rows underneath it untouched.
   *
   * Every function in this file that moves a price, a name, the words, the
   * photo or the stock state calls revalidateMenu, which is why there is
   * one tag rather than one per field.
   *
   * `updateTag`, NOT `revalidateTag`. They are not alternatives here.
   * revalidateTag marks the data stale and then serves the stale copy
   * while it refreshes in the background — so Shahzad would save a price,
   * the page would come back showing the old one, and he would type it
   * again. updateTag is the read-your-own-writes version and exists for
   * exactly this: a person who just pressed Save looking straight at the
   * thing they saved. It is only callable from a Server Action, which
   * every caller of this function is (src/lib/menu/actions.ts).
   */
  updateTag(MENU_TAG);

  revalidatePath("/menu");
  revalidatePath("/menu/[slug]", "page");
  revalidatePath("/");
  // And the manager's own list, which prints the name, the stock state and
  // "price last changed" — all three of which these functions move. Without
  // it a rename saves correctly and the heading above the box goes on
  // showing the old name until something else causes a navigation.
  revalidatePath("/admin");
}
