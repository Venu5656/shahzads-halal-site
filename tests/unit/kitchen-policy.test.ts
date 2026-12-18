import { describe, expect, it } from "vitest";
import { decideKitchenAccess } from "@/lib/auth/kitchen-policy";
import { DEFAULT_STORE, STORES } from "@/lib/stores";

/**
 * The permission boundary for the kitchen screen.
 *
 * There is ONE shared login per shop, which is the right call for a restaurant
 * at 2am and also exactly the sort of credential somebody tries to widen. These
 * tests exist so that "staff see their own shop and nothing else" is a checked
 * property rather than an intention.
 */

describe("a STAFF login is pinned to its own shop", () => {
  it("is allowed into its own shop with no slug asked for", () => {
    const d = decideKitchenAccess("STAFF", "paterson", null);
    expect(d).toEqual({ allowed: true, slug: "paterson", pinned: true });
  });

  it("is allowed when it asks for its own shop explicitly", () => {
    expect(decideKitchenAccess("STAFF", "paterson", "paterson")).toEqual({
      allowed: true,
      slug: "paterson",
      pinned: true,
    });
  });

  it("is REFUSED another shop, and is not quietly redirected to its own", () => {
    const d = decideKitchenAccess("STAFF", "paterson", "sayreville");
    expect(d.allowed).toBe(false);
    // The important half: no slug comes back at all, so a caller cannot
    // accidentally carry on and render somebody else's queue.
    expect(d).not.toHaveProperty("slug");
  });

  it("is refused every other shop in the list", () => {
    for (const mine of STORES) {
      for (const theirs of STORES) {
        const d = decideKitchenAccess("STAFF", mine.slug, theirs.slug);
        expect(d.allowed).toBe(mine.slug === theirs.slug);
      }
    }
  });

  it("sees nothing when its row has no shop", () => {
    for (const empty of [null, undefined, ""]) {
      expect(decideKitchenAccess("STAFF", empty, null)).toEqual({
        allowed: false,
        reason: "no-shop",
      });
    }
  });

  it("sees nothing when its shop is no longer a real shop", () => {
    // A shop closed and removed from stores.ts must not fall back to a default.
    expect(decideKitchenAccess("STAFF", "shop-that-closed", null)).toEqual({
      allowed: false,
      reason: "no-shop",
    });
  });

  it("cannot widen access with a junk or injected slug", () => {
    for (const junk of ["", "../admin", "ALL", "*", "new-brunswick,paterson"]) {
      const d = decideKitchenAccess("STAFF", "paterson", junk);
      // An empty string is falsy, so it reads as "no slug asked for" and the
      // login stays on its own shop. Anything else is a mismatch and refused.
      if (junk === "") expect(d).toEqual({ allowed: true, slug: "paterson", pinned: true });
      else expect(d.allowed).toBe(false);
    }
  });
});

describe("managers and the owner may move between shops", () => {
  it.each(["MANAGER", "OWNER"] as const)("%s can open any shop", (role) => {
    for (const store of STORES) {
      expect(decideKitchenAccess(role, null, store.slug)).toEqual({
        allowed: true,
        slug: store.slug,
        pinned: false,
      });
    }
  });

  it.each(["MANAGER", "OWNER"] as const)("%s falls back rather than failing", (role) => {
    // For these roles picking a shop is navigation, not authorisation, so a bad
    // slug lands somewhere sensible instead of 404ing.
    expect(decideKitchenAccess(role, null, "nonsense")).toEqual({
      allowed: true,
      slug: DEFAULT_STORE,
      pinned: false,
    });
    expect(decideKitchenAccess(role, null, null)).toEqual({
      allowed: true,
      slug: DEFAULT_STORE,
      pinned: false,
    });
  });

  it("is never pinned, so the shop switcher is shown", () => {
    expect(decideKitchenAccess("MANAGER", "paterson", "sayreville").allowed).toBe(true);
  });
});

describe("everybody else", () => {
  it("keeps customers out", () => {
    expect(decideKitchenAccess("CUSTOMER", null, "paterson")).toEqual({
      allowed: false,
      reason: "not-kitchen",
    });
  });

  it("keeps a customer out even if a storeSlug somehow got onto their row", () => {
    expect(decideKitchenAccess("CUSTOMER", "paterson", "paterson").allowed).toBe(false);
  });

  it("refuses a role nobody has written a rule for yet", () => {
    // Guards the default branch: a role added to the enum later must arrive
    // with no access until somebody decides what it may do.
    const future = "DRIVER" as unknown as Parameters<typeof decideKitchenAccess>[0];
    expect(decideKitchenAccess(future, "paterson", "paterson").allowed).toBe(false);
  });
});
