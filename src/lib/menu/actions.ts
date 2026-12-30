"use server";

import { field, type FormState } from "@/lib/auth/schemas";
import {
  refreshMenu,
  setDescription,
  setName,
  setOptionStock,
  setPhoto,
  setPrice,
  setStock,
} from "./manage";
import { STOCK_MODES, type StockMode } from "./stock";
import { isStoreSlug, type StoreSlug } from "@/lib/stores";

/**
 * The manager's server actions.
 *
 * Both re-check the role inside setPrice/setStock rather than trusting that the
 * page they were rendered on was behind a gate. A server action is a public
 * POST endpoint; the gate is wherever the work happens.
 */

const MODES = new Set<string>(STOCK_MODES.map((m) => m.mode));

export async function savePrice(_prev: FormState, form: FormData): Promise<FormState> {
  const itemId = field(form, "itemId") ?? "";
  const price = field(form, "price") ?? "";
  // Absent or empty means the counter price, which is every shop's fallback.
  const store = field(form, "store") ?? "";
  if (!itemId) return { error: "Nothing to save." };
  let shop: StoreSlug | null = null;
  if (store) {
    // An unrecognised shop is a crafted POST, and writing it would create a
    // price row for a shop that does not exist — invisible on the site and
    // impossible to find later.
    if (!isStoreSlug(store)) return { error: "That isn't one of the shops." };
    shop = store;
  }

  const result = await setPrice(itemId, price, shop);
  return result.ok ? { notice: result.message } : { error: result.error, values: { price } };
}

export async function saveStock(_prev: FormState, form: FormData): Promise<FormState> {
  const itemId = field(form, "itemId") ?? "";
  const mode = field(form, "mode") ?? "";
  if (!itemId) return { error: "Nothing to save." };
  // An unrecognised mode is a crafted POST, not a misclick.
  if (!MODES.has(mode)) return { error: "That isn't one of the options." };

  const result = await setStock(itemId, mode as StockMode);
  return result.ok ? { notice: result.message } : { error: result.error };
}

export async function saveName(_prev: FormState, form: FormData): Promise<FormState> {
  const itemId = field(form, "itemId") ?? "";
  const name = field(form, "name") ?? "";
  if (!itemId) return { error: "Nothing to save." };

  const result = await setName(itemId, name);
  return result.ok ? { notice: result.message } : { error: result.error, values: { name } };
}

export async function saveDescription(_prev: FormState, form: FormData): Promise<FormState> {
  const itemId = field(form, "itemId") ?? "";
  const description = field(form, "description") ?? "";
  if (!itemId) return { error: "Nothing to save." };

  const result = await setDescription(itemId, description);
  return result.ok
    ? { notice: result.message }
    : { error: result.error, values: { description } };
}

export async function savePhoto(_prev: FormState, form: FormData): Promise<FormState> {
  const itemId = field(form, "itemId") ?? "";
  const photo = form.get("photo");
  if (!itemId) return { error: "Nothing to save." };
  // Not a File at all means the form was not a multipart submission, which is
  // a crafted POST rather than somebody forgetting to pick a file.
  if (!(photo instanceof File)) return { error: "Choose a photo first." };
  if (photo.size === 0) return { error: "Choose a photo first." };

  const result = await setPhoto(itemId, photo);
  return result.ok ? { notice: result.message } : { error: result.error };
}

/**
 * One flavour off, or back on.
 *
 * The value is the id and the direction together ("<id>:off") because the
 * control is a single toggle button per flavour, and a button carries one
 * value. Splitting them would mean a hidden input per row and a form per
 * row; this is one form for the whole group.
 */
export async function saveOptionStock(_prev: FormState, form: FormData): Promise<FormState> {
  const raw = field(form, "option") ?? "";
  const [optionId, direction] = raw.split(":");
  if (!optionId || (direction !== "on" && direction !== "off")) {
    return { error: "Nothing to change." };
  }
  const result = await setOptionStock(optionId, direction === "on");
  return result.ok ? { notice: result.message } : { error: result.error };
}

/**
 * Re-read the menu from the database.
 *
 * Takes no input, which is the whole point — there is nothing to get wrong
 * and nothing to craft. The role is still checked inside refreshMenu, for
 * the same reason as every other action here: this is a public POST, and a
 * cache a stranger can clear at will is a way to make the site do seven
 * SQL statements per request.
 */
export async function refreshTheMenu(): Promise<FormState> {
  const result = await refreshMenu();
  return result.ok ? { notice: result.message } : { error: result.error };
}
