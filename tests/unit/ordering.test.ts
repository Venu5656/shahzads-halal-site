import { describe, expect, it } from "vitest";
import {
  deepLinksToDish,
  doordashPriceCents,
  orderingReady,
  orderUrl,
  orderFallbackTel,
} from "@/lib/ordering";
import { DOORDASH_ITEMS } from "@/lib/ordering/doordash-items";
import { DEFAULT_STORE, STORES, storeBySlug } from "@/lib/stores";

/**
 * Where "Order now" goes.
 *
 * Every sale this site produces leaves through this module, and it now has two
 * more ways to be wrong than it had when there was one shop and one link:
 *
 *   - it can send somebody to the wrong KITCHEN, which is the expensive one.
 *     A Paterson customer handed the New Brunswick link does not notice until
 *     their food is an hour away.
 *   - it can send somebody to the wrong DISH, or to a dead id. DoorDash owns
 *     these ids and Shahzad can change his menu there, so the failure is not
 *     hypothetical — it is scheduled.
 *
 * The property that mattered before still matters: anything this cannot turn
 * into a real https link comes back null, and null makes the caller offer the
 * phone. These links are constants in the repo now rather than environment
 * variables, so that check guards a typo in a commit instead of a bad deploy —
 * which is the more likely of the two.
 *
 * The earlier version of this file drove everything through
 * NEXT_PUBLIC_ORDER_URL, which held the one business-wide link. That link is
 * gone: it asked every customer to pick a location after they arrived, which
 * is the problem all of this exists to remove.
 */

const NB = storeBySlug("new-brunswick");
const SAYREVILLE = storeBySlug("sayreville");
const PATERSON = storeBySlug("paterson");

describe("the shop", () => {
  it("sends the customer to the shop they chose", () => {
    for (const store of STORES) {
      const url = new URL(orderUrl("header", { store })!);
      expect(url.origin + url.pathname).toBe(store.orderUrl);
      // The store id is in the path, which is the only part DoorDash reads to
      // decide which kitchen cooks it.
      expect(url.pathname).toContain(store.doordashStoreId);
    }
  });

  it("gives the three shops three different links", () => {
    const seen = new Set(STORES.map((s) => orderUrl("header", { store: s })));
    expect(seen.size).toBe(3);
  });

  it("accepts a slug as readily as a store", () => {
    expect(orderUrl("header", { store: "paterson" })).toBe(orderUrl("header", { store: PATERSON }));
  });

  it("falls back to one shop rather than nowhere when nobody has chosen", () => {
    expect(orderUrl("header")).toBe(orderUrl("header", { store: DEFAULT_STORE }));
    expect(orderUrl("header")).not.toBeNull();
  });

  it("falls back to that shop for a slug it does not recognise", () => {
    // Not an error: a stale cookie from a renamed shop must not produce a dead
    // button, and the customer can still see which shop they got.
    expect(orderUrl("header", { store: "edison" as never })).toBe(
      orderUrl("header", { store: DEFAULT_STORE }),
    );
  });

  it("does not drop a delivery customer into pickup mode", () => {
    // The links DoorDash issued all carried ?pickup=true. All three shops
    // deliver, and that parameter makes a delivery customer notice they have
    // left this site.
    for (const store of STORES) {
      expect(new URL(orderUrl("header", { store })!).searchParams.has("pickup")).toBe(false);
    }
  });

  it("reports every shop ready to order from", () => {
    for (const store of STORES) expect(orderingReady(store)).toBe(true);
    expect(orderingReady()).toBe(true);
  });

  it("sends everyone over https", () => {
    for (const store of STORES) {
      expect(new URL(store.orderUrl).protocol).toBe("https:");
    }
  });
});

describe("the dish", () => {
  it("opens the dish, not the menu", () => {
    const url = new URL(orderUrl("item-chicken-over-rice", { store: NB, dish: "chicken-over-rice" })!);
    expect(url.searchParams.get("itemId")).toBe("44373243550");
  });

  it("opens the same dish under a different id at each shop", () => {
    const ids = STORES.map((store) =>
      new URL(orderUrl("x", { store, dish: "chicken-over-rice" })!).searchParams.get("itemId"),
    );
    // Three real ids, all different. A single id reused would be a mapping bug
    // that silently orders the wrong shop's dish.
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(3);
  });

  it("knows the Sayreville spelling of a dish Shahzad named differently", () => {
    // He calls the chicken-and-lamb platter "Combo Over Rice" there and
    // "Chicken & Lamb Over Rice" at the other two. Matching on name alone
    // would have dropped this one.
    expect(deepLinksToDish("mix-platter", SAYREVILLE)).toBe(true);
    expect(
      new URL(orderUrl("x", { store: SAYREVILLE, dish: "mix-platter" })!).searchParams.get("itemId"),
    ).toBe("44752435562");
  });

  it("opens the shop's menu for a dish that is not on DoorDash", () => {
    // The Salad Platter was built for this site and never added there.
    const url = new URL(orderUrl("item-salad-platter", { store: NB, dish: "salad-platter" })!);
    expect(url.searchParams.has("itemId")).toBe(false);
    expect(deepLinksToDish("salad-platter", NB)).toBe(false);
  });

  it("opens the shop's menu for a dish missing from that one shop", () => {
    // 2 Pc Fish over Rice is on two of the three menus.
    expect(deepLinksToDish("fish-over-rice", NB)).toBe(true);
    expect(deepLinksToDish("fish-over-rice", PATERSON)).toBe(false);
    const url = new URL(orderUrl("x", { store: PATERSON, dish: "fish-over-rice" })!);
    expect(url.searchParams.has("itemId")).toBe(false);
  });

  it("ignores a dish slug it has never heard of", () => {
    const url = new URL(orderUrl("x", { store: NB, dish: "pizza" })!);
    expect(url.searchParams.has("itemId")).toBe(false);
  });

  it("avoids the dearer of two identical listings", () => {
    // Paterson lists Chicken Gyro twice, at $9.99 and $13.99. Nobody should be
    // sent to the $13.99 one for the same gyro.
    expect(doordashPriceCents("chicken-gyro", PATERSON)).toBe(999);
  });
});

describe("the tag that proves the site works", () => {
  it("carries where the customer came from", () => {
    const url = new URL(orderUrl("item-chicken-over-rice", { store: NB })!);
    expect(url.searchParams.get("utm_source")).toBe("website");
    expect(url.searchParams.get("utm_medium")).toBe("referral");
    // The campaign names the button, which is the only way to tell the
    // homepage's plate apart from a menu page in DoorDash's own reporting.
    expect(url.searchParams.get("utm_campaign")).toBe("item-chicken-over-rice");
  });

  it("tags each button differently", () => {
    const header = new URL(orderUrl("header", { store: NB })!);
    const dish = new URL(orderUrl("item-falafel-over-rice", { store: NB })!);
    expect(header.searchParams.get("utm_campaign")).toBe("header");
    expect(dish.searchParams.get("utm_campaign")).toBe("item-falafel-over-rice");
  });

  it("keeps the tags alongside the dish rather than instead of it", () => {
    const url = new URL(orderUrl("x", { store: NB, dish: "chicken-over-rice" })!);
    expect(url.searchParams.get("itemId")).toBe("44373243550");
    expect(url.searchParams.get("utm_source")).toBe("website");
  });
});

describe("the table itself", () => {
  it("holds a plausible id for every dish it claims", () => {
    for (const [dish, stores] of Object.entries(DOORDASH_ITEMS)) {
      for (const [storeSlug, item] of Object.entries(stores)) {
        expect(item!.itemId, `${dish} @ ${storeSlug}`).toMatch(/^\d{8,}$/);
        expect(item!.priceCents, `${dish} @ ${storeSlug}`).toBeGreaterThan(0);
      }
    }
  });

  it("never gives two dishes the same id at one shop", () => {
    // The failure this catches is a mapping mistake that quietly orders
    // somebody a cheeseburger when they asked for a gyro.
    for (const store of STORES) {
      const ids = Object.entries(DOORDASH_ITEMS)
        .map(([, s]) => s[store.slug]?.itemId)
        .filter(Boolean);
      expect(new Set(ids).size, store.slug).toBe(ids.length);
    }
  });

  it("links most of the menu, so a regression is visible", () => {
    // Not a count to chase. If this drops sharply, the name matching in
    // scripts/doordash-items.mjs has stopped working and nearly every button
    // has quietly fallen back to the menu page.
    expect(Object.keys(DOORDASH_ITEMS).length).toBeGreaterThanOrEqual(45);
  });
});

describe("when the link will not build", () => {
  /*
   * The number offered when the link cannot be built is the shop's OWN, not
   * one shop's for everybody. Somebody in Paterson told to "call to order"
   * must not be given New Brunswick's counter — that is a forty-minute
   * drive away and cannot take their order.
   */
  it("offers each shop its own number", () => {
    for (const shop of STORES) {
      expect(orderFallbackTel(shop)).toBe(shop.phone);
    }
  });

  it("falls back to a line somebody answers when a shop has no number yet", () => {
    const numberless = { ...NB, phone: null };
    expect(orderFallbackTel(numberless)).toBe("+18482021430");
  });

  it("returns null rather than a broken string", () => {
    const broken = { ...NB, orderUrl: "https://not a url at all" };
    expect(orderUrl("header", { store: broken })).toBeNull();
    expect(orderingReady(broken)).toBe(false);
  });

  it("will not send a customer over plain http", () => {
    const insecure = { ...NB, orderUrl: "http://order.online/business/1013632" };
    expect(orderUrl("header", { store: insecure })).toBeNull();
  });

  it("will not follow a javascript: value pasted in by mistake", () => {
    const nasty = { ...NB, orderUrl: "javascript:alert(1)" };
    expect(orderUrl("header", { store: nasty })).toBeNull();
    expect(orderingReady(nasty)).toBe(false);
  });

  it("will not accept a bare scheme with nothing after it", () => {
    expect(orderUrl("header", { store: { ...NB, orderUrl: "https://" } })).toBeNull();
  });
});
