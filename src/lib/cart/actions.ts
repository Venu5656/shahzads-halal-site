"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/dal";
import { chosenStore } from "@/lib/store-choice";
import { getMenuItem } from "@/lib/menu/queries";
import { priceLine, MAX_CART_LINES, MAX_NOTE_LENGTH, MAX_QUANTITY } from "@/lib/menu/pricing";
import { ensureCartKey } from "./cart";
import { afterAddHref } from "./panel";

/**
 * Changing the basket.
 *
 * Every one of these re-prices the line on the server before writing it. The
 * browser's arithmetic is a preview; what gets stored has been checked against
 * rows read fresh from the database, so a tampered form cannot attach a
 * cheaper item's options or exceed a group's maximum.
 */

export type CartActionState = { ok: true; message?: string } | { ok: false; error: string };

async function cartIdForWrite(): Promise<string> {
  const key = await ensureCartKey();
  const user = await getCurrentUser();

  const existing = await prisma.cart.findUnique({ where: { cartKey: key }, select: { id: true } });
  if (existing) return existing.id;

  // A signed-in customer may already have a basket under a different key — from
  // another device, or from before this browser cleared its cookies. Reuse it
  // and re-point the key at it rather than starting a second one.
  if (user) {
    const mine = await prisma.cart.findFirst({ where: { userId: user.id }, select: { id: true } });
    if (mine) {
      await prisma.cart.update({ where: { id: mine.id }, data: { cartKey: key } });
      return mine.id;
    }
  }

  const made = await prisma.cart.create({
    data: { cartKey: key, userId: user?.id ?? null },
    select: { id: true },
  });
  return made.id;
}

export async function addToCart(_prev: unknown, form: FormData): Promise<CartActionState> {
  const slug = String(form.get("slug") ?? "");
  const quantity = Number(form.get("quantity") ?? 1);
  const note = String(form.get("note") ?? "").trim().slice(0, MAX_NOTE_LENGTH) || null;
  const optionIds = form.getAll("option").map(String).filter(Boolean);

  const store = (await chosenStore()).slug;
  const item = await getMenuItem(slug, store);
  if (!item) return { ok: false, error: "That dish is no longer on the menu." };

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    return { ok: false, error: `Choose between 1 and ${MAX_QUANTITY}.` };
  }

  // The real check. Enforces the item is orderable, every option exists and is
  // available, and each group's min and max are respected.
  const priced = priceLine(item, optionIds, quantity, note);
  if (!priced.ok) {
    return { ok: false, error: priced.problems[0]?.message ?? "That combination isn't available." };
  }

  const cartId = await cartIdForWrite();

  /*
   * An identical line is merged rather than repeated.
   *
   * Same dish, same options, same note means the customer wants two of a thing,
   * not two lines that look the same — and a basket that lists "Chicken over
   * rice" three times is one somebody has to read carefully to check.
   */
  const sameKey = [...optionIds].sort().join("|");
  const siblings = await prisma.cartItem.findMany({
    where: { cartId, menuItemId: item.id, note },
    select: { id: true, quantity: true, selectedOptionIds: true },
  });
  const twin = siblings.find((s) => [...s.selectedOptionIds].sort().join("|") === sameKey);

  if (twin) {
    const merged = Math.min(MAX_QUANTITY, twin.quantity + quantity);
    await prisma.cartItem.update({ where: { id: twin.id }, data: { quantity: merged } });
  } else {
    // Only a NEW line can push the basket over the cap; adding another of
    // something already in it merges above and is always allowed.
    const lines = await prisma.cartItem.count({ where: { cartId } });
    if (lines >= MAX_CART_LINES) {
      return {
        ok: false,
        error: `That is ${MAX_CART_LINES} different things in one basket. Take something out, or place a second order.`,
      };
    }

    await prisma.cartItem.create({
      data: { cartId, menuItemId: item.id, quantity, note, selectedOptionIds: optionIds },
    });
  }

  await prisma.cart.update({ where: { id: cartId }, data: { updatedAt: new Date() } });
  revalidatePath("/", "layout");

  /*
   * Back to where they were, with the basket open over it.
   *
   * Adding fries used to land the customer on /cart — a page with no food on
   * it — and the next thing anybody does after adding fries is add a drink.
   * The panel keeps the menu underneath.
   */
  redirect(afterAddHref(String(form.get("returnTo") ?? "") || null));
}

export async function setLineQuantity(_prev: unknown, form: FormData): Promise<CartActionState> {
  const id = String(form.get("lineId") ?? "");
  const quantity = Number(form.get("quantity") ?? 0);

  const line = await prisma.cartItem.findUnique({
    where: { id },
    select: { id: true, cart: { select: { id: true, cartKey: true, userId: true } } },
  });
  if (!line || !(await ownsCart(line.cart))) return { ok: false, error: "That isn't in your basket." };

  if (quantity <= 0) {
    await prisma.cartItem.delete({ where: { id } });
  } else if (Number.isInteger(quantity) && quantity <= MAX_QUANTITY) {
    await prisma.cartItem.update({ where: { id }, data: { quantity } });
  } else {
    return { ok: false, error: `Choose between 1 and ${MAX_QUANTITY}.` };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function removeLine(_prev: unknown, form: FormData): Promise<CartActionState> {
  const id = String(form.get("lineId") ?? "");
  const line = await prisma.cartItem.findUnique({
    where: { id },
    select: { id: true, cart: { select: { id: true, cartKey: true, userId: true } } },
  });
  if (!line || !(await ownsCart(line.cart))) return { ok: false, error: "That isn't in your basket." };

  await prisma.cartItem.delete({ where: { id } });
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Is this basket the caller's?
 *
 * A cart id arrives in a form field, so it is a claim, not proof. Checked
 * against the cookie and the session — otherwise anybody could empty anybody
 * else's basket by guessing an id.
 */
async function ownsCart(cart: { cartKey: string; userId: string | null }): Promise<boolean> {
  const { cookies } = await import("next/headers");
  const key = (await cookies()).get("cart")?.value;
  if (key && cart.cartKey === key) return true;
  const user = await getCurrentUser();
  return Boolean(user && cart.userId === user.id);
}
