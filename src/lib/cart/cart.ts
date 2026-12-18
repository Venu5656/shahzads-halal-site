import "server-only";
import { cookies } from "next/headers";
import { servedOverHttps } from "@/lib/http";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/dal";
import { chosenStore } from "@/lib/store-choice";
import { priceLine, type PricedLine } from "@/lib/menu/pricing";
import { type MenuItemView } from "@/lib/menu/queries";
import type { StoreSlug } from "@/lib/stores";

/**
 * The basket.
 *
 * Kept on the server, keyed by a cookie, so it survives a reload, a second tab
 * and — the one that matters — signing in halfway through. The cookie holds
 * nothing but an opaque key; everything about the basket lives in the database
 * where its prices can be re-read rather than trusted.
 *
 * **Prices are never stored in the cart.** A CartItem holds an item id, option
 * ids, a quantity and a note. Every price is recomputed from the menu, for the
 * shop currently chosen, every time the basket is read. That is deliberate: a
 * price kept in the row would silently become whatever it was when the thing
 * was added, and a basket built at 1am for one shop must not be charged at
 * another shop's prices just because the customer switched.
 */

export const CART_COOKIE = "cart";
const CART_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

/** The basket's key, minted on first use. */
async function readCartKey(): Promise<string | null> {
  return (await cookies()).get(CART_COOKIE)?.value ?? null;
}

/**
 * The key, creating one if there is none.
 *
 * Only callable from a server action or route handler — Next refuses a cookie
 * write during a page render, which is why reading and creating are separate
 * functions here rather than one convenient one.
 */
export async function ensureCartKey(): Promise<string> {
  const existing = await readCartKey();
  if (existing) return existing;

  const key = randomBytes(24).toString("base64url");
  (await cookies()).set(CART_COOKIE, key, {
    httpOnly: true,
    sameSite: "lax",
    /*
     * Taken from the request, not from NODE_ENV.
     *
     * Marking it Secure on a production build being served over plain http
     * means the browser throws it away without a word — and the symptom is
     * not an error, it is a basket that silently never fills: the add
     * succeeds, the redirect happens, and the next page has no cart. That
     * is what this was doing on every non-https deployment, including a
     * production build run locally.
     *
     * The shop and order-mode cookies already decide this way, and
     * `servedOverHttps` carries the long explanation. Vercel terminates TLS
     * and forwards x-forwarded-proto, so the real site still gets Secure.
     */
    secure: await servedOverHttps(),
    path: "/",
    maxAge: CART_COOKIE_MAX_AGE,
  });
  return key;
}

export type CartLine = {
  id: string;
  item: MenuItemView;
  quantity: number;
  note: string | null;
  /** Null when the line can no longer be priced — sold out, or options gone. */
  priced: PricedLine | null;
  /** Everything wrong with this line, in words a customer can act on. */
  problems: string[];
};

export type LoadedCart = {
  /** Null when nothing has ever been added. */
  id: string | null;
  lines: CartLine[];
  itemCount: number;
  subtotalCents: number;
  /** True when at least one line cannot currently be ordered. */
  hasProblems: boolean;
  store: StoreSlug;
};

const EMPTY = (store: StoreSlug): LoadedCart => ({
  id: null,
  lines: [],
  itemCount: 0,
  subtotalCents: 0,
  hasProblems: false,
  store,
});

/**
 * The basket, priced for the shop currently chosen.
 *
 * Found by cookie first, then by account: a customer who signs in on a second
 * device should still see what they put in the basket on the first.
 */
export async function loadCart(): Promise<LoadedCart> {
  const store = (await chosenStore()).slug;
  const key = await readCartKey();
  const user = await getCurrentUser();

  if (!key && !user) return EMPTY(store);

  const cart = await prisma.cart.findFirst({
    where: key && user ? { OR: [{ cartKey: key }, { userId: user.id }] } : key ? { cartKey: key } : { userId: user!.id },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      items: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          quantity: true,
          note: true,
          selectedOptionIds: true,
          menuItem: { select: { slug: true } },
        },
      },
    },
  });
  if (!cart || cart.items.length === 0) return EMPTY(store);

  // One query for every distinct dish in the basket, priced for this shop.
  const { getPricedItemsBySlug } = await import("@/lib/menu/queries");
  const bySlug = await getPricedItemsBySlug(
    [...new Set(cart.items.map((i) => i.menuItem.slug))],
    store,
  );

  const lines: CartLine[] = [];
  for (const row of cart.items) {
    const item = bySlug.get(row.menuItem.slug);
    if (!item) {
      // The dish was retired out from under the basket.
      continue;
    }
    const result = priceLine(item, row.selectedOptionIds, row.quantity, row.note);
    lines.push({
      id: row.id,
      item,
      quantity: row.quantity,
      note: row.note,
      priced: result.ok ? result.line : null,
      problems: result.ok ? [] : result.problems.map((p) => p.message),
    });
  }

  const subtotalCents = lines.reduce((sum, l) => sum + (l.priced?.lineTotalCents ?? 0), 0);
  const itemCount = lines.reduce((sum, l) => sum + l.quantity, 0);

  return {
    id: cart.id,
    lines,
    itemCount,
    subtotalCents,
    hasProblems: lines.some((l) => l.priced === null),
    store,
  };
}

/** Just the number for the header badge, without pricing anything. */
export async function cartCount(): Promise<number> {
  const key = await readCartKey();
  const user = await getCurrentUser();
  if (!key && !user) return 0;

  const cart = await prisma.cart.findFirst({
    where: key && user ? { OR: [{ cartKey: key }, { userId: user.id }] } : key ? { cartKey: key } : { userId: user!.id },
    orderBy: { updatedAt: "desc" },
    select: { items: { select: { quantity: true } } },
  });
  return cart?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;
}

/**
 * Attach a guest basket to the account that just signed in.
 *
 * Called from the login action. If the account already had a basket, the guest
 * lines are moved into it and the guest cart is dropped — keeping both would
 * leave a customer with two baskets and no way to see the other.
 */
export async function claimCartForUser(userId: string): Promise<void> {
  const key = await readCartKey();
  if (!key) return;

  const guest = await prisma.cart.findUnique({
    where: { cartKey: key },
    select: { id: true, userId: true },
  });
  if (!guest || guest.userId === userId) return;

  const existing = await prisma.cart.findFirst({
    where: { userId, NOT: { id: guest.id } },
    select: { id: true },
  });

  if (!existing) {
    await prisma.cart.update({ where: { id: guest.id }, data: { userId } });
    return;
  }

  await prisma.$transaction([
    prisma.cartItem.updateMany({ where: { cartId: guest.id }, data: { cartId: existing.id } }),
    prisma.cart.delete({ where: { id: guest.id } }),
    prisma.cart.update({ where: { id: existing.id }, data: { cartKey: key } }),
  ]);
}
