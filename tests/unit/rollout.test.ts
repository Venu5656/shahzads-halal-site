import { describe, expect, it } from "vitest";
import { STORES, DEFAULT_STORE } from "@/lib/stores";

/**
 * The staged rollout.
 *
 * New Brunswick takes its orders on this site; Sayreville and Paterson
 * hand theirs to their own ordering page until each is switched on. The
 * switch itself lives in the database, so what can be pinned here is the
 * shape around it — and the one invariant that matters: every shop has
 * somewhere to send an order, whichever side of the switch it is on.
 */
describe("the shops being switched on one at a time", () => {
  it("has a first shop, and it is the default", () => {
    // The default shop is the one a visitor who never chooses is quoted,
    // so the shop that goes live first had better be that one — otherwise
    // most people meet the half of the site that cannot take their money.
    expect(DEFAULT_STORE).toBe("new-brunswick");
    expect(STORES.some((s) => s.slug === DEFAULT_STORE)).toBe(true);
  });

  it("can hand every shop off, including the ones not switched on", () => {
    // A shop that does not take orders here MUST have a working ordering
    // link, or its customers have nowhere at all to go. This is the thing
    // that breaks silently if a shop is added without one.
    for (const store of STORES) {
      expect(store.orderUrl, store.slug).toMatch(/^https:\/\//);
      expect(store.doordashStoreId, store.slug).toBeTruthy();
    }
  });
});
