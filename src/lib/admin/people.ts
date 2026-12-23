"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { setKitchenPin } from "@/lib/auth/kitchen-pin";
import { stripeConfiguredForStore } from "@/lib/payments/accounts";
import { endAllKitchenSessions } from "@/lib/auth/kitchen-session";
import { enqueueTestTicket, issuePrinterKey } from "@/lib/printing/queue";
import { requestMeta } from "@/lib/auth/request";
import { isStoreSlug, storeBySlug } from "@/lib/stores";

/**
 * The shop floor's PIN, and nothing else.
 *
 * This module used to create and switch off back-office accounts too. The
 * owner is the only person who opens the back office, so that was
 * machinery for a situation that does not exist — a second account to
 * forget the password to, and a switch nobody would ever throw.
 *
 * The PIN stays because it is the only credential anybody else in the
 * business holds: shared by whoever is on shift, written on things, and
 * takeable back only by changing it.
 *
 * Re-derives the actor from the session, like every action here. Nothing
 * about who may do what is taken from the form.
 */

export type PeopleResult = { ok: true; notice?: string } | { ok: false; error: string };

/** The one action that hands a secret back, because it must be typed in. */
export type PrinterKeyResult =
  | { ok: true; key: string; shopName: string; url: string }
  | { ok: false; error: string };

/**
 * Give this shop's ticket printer a key, and show it once.
 *
 * The printer authenticates with a string it posts on every poll, so one
 * has to exist before any ticket can be collected. It is generated here
 * rather than typed, because a key somebody invents is a key somebody can
 * guess, and this one is never entered twice: it goes straight from this
 * screen into the printer's own settings page.
 *
 * Pressing this again is how a printer is revoked — a replaced unit, a
 * key that went somewhere it should not have. The old printer stops being
 * answered the moment the new key is saved, so the instruction that comes
 * back is not optional: until somebody types it into the printer, that
 * shop prints nothing.
 */
export async function makePrinterKey(_prev: unknown, raw: FormData): Promise<PrinterKeyResult> {
  const actor = await requireRole(BACK_OFFICE_ROLES, "/admin/people");
  const storeSlug = String(raw.get("storeSlug") ?? "");
  if (!isStoreSlug(storeSlug)) return { ok: false, error: "Which shop?" };

  const key = await issuePrinterKey(storeSlug);

  const meta = await requestMeta();
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "printer.key",
      entityType: "StoreSettings",
      entityId: storeSlug,
      // The key itself is never written here, for the same reason the PIN
      // is not: an audit trail is not a place to keep working credentials.
      ipHash: meta.ipHash,
    },
  });

  revalidatePath("/admin/people");
  return {
    ok: true,
    key,
    shopName: storeBySlug(storeSlug).name,
    url: `${siteUrl()}/api/print/${storeSlug}`,
  };
}

/**
 * Put a test ticket in the queue.
 *
 * Wanted within an hour of the first printer being set up, when the only
 * way to find out whether any of it worked was to place a real order and
 * pay for it with a real card. It proves the last and least testable link
 * — that paper physically comes out — without involving a customer.
 */
export async function sendTestTicket(_prev: unknown, raw: FormData): Promise<PeopleResult> {
  await requireRole(BACK_OFFICE_ROLES, "/admin/people");
  const storeSlug = String(raw.get("storeSlug") ?? "");
  if (!isStoreSlug(storeSlug)) return { ok: false, error: "Which shop?" };

  const settings = await prisma.storeSettings.findUnique({
    where: { storeSlug },
    select: { printerKeyHash: true },
  });
  if (!settings?.printerKeyHash) {
    return { ok: false, error: "Set the printer up first — it has no key yet." };
  }

  await enqueueTestTicket(storeSlug);
  revalidatePath("/admin/people");
  return {
    ok: true,
    notice:
      "Test ticket queued. It should print within about ten seconds — if it does not, the printer is not reaching this site.",
  };
}

/**
 * The address the printer polls.
 *
 * Read from the environment rather than from the request, because this
 * string is typed into a device that will still be posting to it in two
 * years. A preview deployment's hostname would stop existing.
 */
function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "https://shahzadshalalfoods.com";
}

/**
 * Set or change a shop's kitchen PIN.
 *
 * The only control the shop floor has, and it does two jobs at once: it is
 * how a new shop is opened up, and it is how a PIN that has been seen by
 * somebody who no longer works there is revoked. Changing it throws every
 * tablet at that shop off, because a new PIN that left last night's screens
 * signed in would revoke nothing.
 *
 * A manager may set the PIN for any shop. That is wrong once the second
 * owner's shops are live on this system and is deliberately left for then,
 * along with the rest of the data separation between the two businesses —
 * see the note on StoreSettings.takesOrdersHere.
 */
export async function changeKitchenPin(_prev: unknown, raw: FormData): Promise<PeopleResult> {
  const actor = await requireRole(BACK_OFFICE_ROLES, "/admin/people");
  const storeSlug = String(raw.get("storeSlug") ?? "");
  const pin = String(raw.get("pin") ?? "").replace(/\D/g, "");

  if (!isStoreSlug(storeSlug)) return { ok: false, error: "Which shop?" };

  const result = await setKitchenPin(storeSlug, pin, actor.name);
  if (!result.ok) return { ok: false, error: result.error };

  // Every tablet at that shop, including one open on the counter right now.
  await endAllKitchenSessions(storeSlug);

  const meta = await requestMeta();
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "kitchen.pin",
      entityType: "StoreSettings",
      entityId: storeSlug,
      // The PIN itself is never written here, obviously — only that it moved.
      ipHash: meta.ipHash,
    },
  });

  revalidatePath("/admin/people");
  revalidatePath("/kitchen");
  return {
    ok: true,
    notice: `${storeBySlug(storeSlug).name}'s PIN is changed. Any tablet still signed in there has been logged off.`,
  };
}

/**
 * Switch a shop onto this system, or back off it.
 *
 * The rollout control. Until now the flag was enforced in six places and
 * set by nothing but a migration, so turning a shop on meant a deploy —
 * which is also what forced New Brunswick live the instant its migration
 * ran, with no chance to check anything first.
 *
 * **It refuses to switch a shop on that cannot actually serve.** Two
 * things have to be true, and both failures look identical to the
 * customer — an order they placed and paid for that never becomes food:
 *
 *   * a kitchen PIN, or nobody at that shop can open the order screen and
 *     a paid ticket is invisible to the counter;
 *   * a Stripe key for that shop's owner, or the checkout cannot take the
 *     money and the order expires unpaid five minutes later.
 *
 * Switching OFF is never blocked. That is the way back, and a way back
 * with conditions on it is not one.
 */
export async function setShopTakesOrders(_prev: unknown, raw: FormData): Promise<PeopleResult> {
  const actor = await requireRole(BACK_OFFICE_ROLES, "/admin/people");
  const storeSlug = String(raw.get("storeSlug") ?? "");
  const on = raw.get("on") === "1";

  if (!isStoreSlug(storeSlug)) return { ok: false, error: "Which shop?" };
  const shop = storeBySlug(storeSlug);

  if (on) {
    const settings = await prisma.storeSettings.findUnique({
      where: { storeSlug },
      select: { kitchenPinHash: true },
    });
    if (!settings?.kitchenPinHash) {
      return {
        ok: false,
        error: `Set ${shop.name}'s kitchen PIN first — without it nobody there can see an order.`,
      };
    }
    if (!stripeConfiguredForStore(storeSlug)) {
      return {
        ok: false,
        error: `${shop.name} has no Stripe account connected, so it cannot take the money.`,
      };
    }
  }

  await prisma.storeSettings.update({
    where: { storeSlug },
    data: { takesOrdersHere: on },
  });

  const meta = await requestMeta();
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: on ? "shop.takes-orders.on" : "shop.takes-orders.off",
      entityType: "StoreSettings",
      entityId: storeSlug,
      ipHash: meta.ipHash,
    },
  });

  // Every surface that draws a basket, quotes a price or takes an order.
  revalidatePath("/", "layout");
  return {
    ok: true,
    notice: on
      ? `${shop.name} is now taking orders on this site.`
      : `${shop.name} is back to its own ordering page. Nothing here can take an order for it.`,
  };
}
