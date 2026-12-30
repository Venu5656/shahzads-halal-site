import { describe, expect, it } from "vitest";
import { priceAt, type ManagedItem } from "@/lib/menu/manage";
import { DOORDASH_ITEMS } from "@/lib/ordering/doordash-items";
import { STORES } from "@/lib/stores";

/**
 * Which price a shop charges.
 *
 * The fallback is the whole design: a dish with no price of its own at a shop
 * is on the counter price, which is true of most of the menu, so only the
 * differences are written down. That keeps the table small and means one
 * counter-price edit still reaches every shop that agrees with it.
 *
 * The failure worth guarding is the quiet one. If the fallback returned null
 * instead of the counter price, fifty dishes would read "Ask in store" at two
 * of the three shops and nothing would look broken — the pages would render,
 * the buttons would work, and the menu would simply stop quoting prices.
 */

const dish = (over: Partial<ManagedItem> = {}): ManagedItem => ({
  id: "x",
  name: "Chicken over Rice",
  slug: "chicken-over-rice",
  categoryName: "Signature Platters",
  categorySlug: "platters",
  basePriceCents: 1299,
  storePrices: {},
  isAvailable: true,
  outOfStockUntil: null,
  lastPriceChangeAt: null,
  flavourGroups: [],
  description: "",
  imagePath: "",
  ...over,
});

describe("what a shop charges", () => {
  it("uses the shop's own price when it has one", () => {
    const item = dish({ storePrices: { sayreville: 1400 } });
    expect(priceAt(item, "sayreville")).toBe(1400);
  });

  it("falls back to the counter price at a shop with no price of its own", () => {
    const item = dish({ storePrices: { sayreville: 1400 } });
    expect(priceAt(item, "new-brunswick")).toBe(1299);
    expect(priceAt(item, "paterson")).toBe(1299);
  });

  it("gives the counter price when no shop is chosen", () => {
    expect(priceAt(dish({ storePrices: { sayreville: 1400 } }), null)).toBe(1299);
  });

  it("keeps an unpriced dish unpriced rather than inventing a number", () => {
    const item = dish({ basePriceCents: null });
    expect(priceAt(item, null)).toBeNull();
    for (const store of STORES) expect(priceAt(item, store.slug)).toBeNull();
  });

  it("lets a shop price a dish the counter has not priced", () => {
    // Not the normal way round, but it must not be lost: a shop price is a
    // real price even when the counter price is still to be decided.
    const item = dish({ basePriceCents: null, storePrices: { paterson: 1399 } });
    expect(priceAt(item, "paterson")).toBe(1399);
    expect(priceAt(item, "new-brunswick")).toBeNull();
  });

  it("treats a shop price of zero as a price, not as absent", () => {
    // ?? rather than ||. A free item is a price; falsy-checking it here would
    // silently charge the counter price for something given away.
    const item = dish({ storePrices: { paterson: 0 } });
    expect(priceAt(item, "paterson")).toBe(0);
  });
});

describe("against what DoorDash actually charges", () => {
  it("knows the three shops disagree, which is why any of this exists", () => {
    const perStore = DOORDASH_ITEMS["chicken-over-rice"]!;
    const prices = STORES.map((s) => perStore[s.slug]?.priceCents);
    expect(new Set(prices).size).toBeGreaterThan(1);
  });

  it("has a price beside every id it holds", () => {
    // An id without a price would deep-link correctly and quote nothing, which
    // is the one combination that looks fine and is not.
    for (const [slug, stores] of Object.entries(DOORDASH_ITEMS)) {
      for (const [store, item] of Object.entries(stores)) {
        expect(item!.priceCents, `${slug} @ ${store}`).toBeGreaterThan(0);
      }
    }
  });
});
