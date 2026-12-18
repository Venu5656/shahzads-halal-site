import { describe, expect, it } from "vitest";
import { decideKitchenAccess } from "@/lib/auth/kitchen-policy";
import { DEFAULT_STORE, STORES } from "@/lib/stores";

/**
 * The permission boundary for the kitchen screen.
 *
 * Two doors: a tablet that has tapped its shop's six-digit PIN in, and a
 * manager signed in properly. The thing these tests exist to hold down is
 * that a tablet sees ITS shop and nothing else — a shared screen on a
 * counter is exactly the credential somebody tries to widen, and the only
 * defence that holds is never trusting the request to say which shop it is
 * for.
 */

describe("a tablet is pinned to the shop whose PIN it tapped in", () => {
  it("is allowed into its own shop with no slug asked for", () => {
    expect(decideKitchenAccess("paterson", null, null)).toEqual({
      allowed: true,
      slug: "paterson",
      pinned: true,
    });
  });

  it("is allowed when it asks for its own shop explicitly", () => {
    expect(decideKitchenAccess("paterson", null, "paterson")).toEqual({
      allowed: true,
      slug: "paterson",
      pinned: true,
    });
  });

  it("is REFUSED another shop, and is not quietly redirected to its own", () => {
    const d = decideKitchenAccess("paterson", null, "sayreville");
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.reason).toBe("wrong-shop");
  });

  it("is refused every other shop in turn", () => {
    for (const other of STORES.filter((s) => s.slug !== "paterson")) {
      expect(decideKitchenAccess("paterson", null, other.slug).allowed).toBe(false);
    }
  });

  /*
   * The PIN session wins over a signed-in user on the same device. A manager
   * who logs in on the counter tablet to check something must not silently
   * take it off its own shop and leave it pointed somewhere else.
   */
  it("keeps its shop even when a manager is also signed in on the device", () => {
    expect(decideKitchenAccess("paterson", "MANAGER", null)).toEqual({
      allowed: true,
      slug: "paterson",
      pinned: true,
    });
  });

  it("is refused a shop that has been taken out of stores.ts", () => {
    const d = decideKitchenAccess("shop-that-closed", null, null);
    expect(d.allowed).toBe(false);
  });
});

describe("a manager or the owner may look at any shop", () => {
  it("lets a manager pick a shop", () => {
    expect(decideKitchenAccess(null, "MANAGER", "sayreville")).toEqual({
      allowed: true,
      slug: "sayreville",
      pinned: false,
    });
  });

  it("lets the owner pick a shop", () => {
    expect(decideKitchenAccess(null, "OWNER", "paterson")).toEqual({
      allowed: true,
      slug: "paterson",
      pinned: false,
    });
  });

  it("falls back to the default shop rather than failing on a bad slug", () => {
    expect(decideKitchenAccess(null, "OWNER", "not-a-shop")).toEqual({
      allowed: true,
      slug: DEFAULT_STORE,
      pinned: false,
    });
  });

  it("is never pinned, because choosing a shop is navigation for them", () => {
    for (const role of ["MANAGER", "OWNER"] as const) {
      const d = decideKitchenAccess(null, role, null);
      expect(d.allowed).toBe(true);
      if (d.allowed) expect(d.pinned).toBe(false);
    }
  });
});

describe("everybody else", () => {
  /*
   * "no-pin" is the front door, not a refusal: a tablet that has not been
   * tapped in yet gets the keypad. Distinguishing it from "not-kitchen"
   * is the whole reason the reason field exists.
   */
  it("gives a device with no PIN and nobody signed in the keypad", () => {
    const d = decideKitchenAccess(null, null, null);
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.reason).toBe("no-pin");
  });

  it("REFUSES a signed-in customer outright", () => {
    const d = decideKitchenAccess(null, "CUSTOMER", null);
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.reason).toBe("not-kitchen");
  });

  /*
   * STAFF was the old shared shop account. The PIN replaced it, and a row
   * left over from then must not still be a way in — least of all a way in
   * that no longer has a shop attached to scope it.
   */
  it("REFUSES a leftover STAFF account, which is no longer a way in", () => {
    const d = decideKitchenAccess(null, "STAFF", null);
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.reason).toBe("not-kitchen");
  });

  it("REFUSES a leftover STAFF account even when it asks for a real shop", () => {
    expect(decideKitchenAccess(null, "STAFF", "paterson").allowed).toBe(false);
  });

  it("does not let an empty-string PIN session stand in for one", () => {
    const d = decideKitchenAccess("", null, null);
    expect(d.allowed).toBe(false);
  });
});
