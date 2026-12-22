import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  accountForStore,
  accountOwnsStore,
  isStripeAccount,
  secretKeyForStore,
  secretKeyVar,
  stripeConfiguredForStore,
  webhookSecretForAccount,
  webhookSecretVar,
} from "@/lib/payments/accounts";
import { STORES } from "@/lib/stores";

/**
 * Whose bank account the money lands in.
 *
 * Two businesses share this site: New Brunswick is one owner's, Sayreville
 * and Paterson the other's. Getting this wrong does not throw, does not log
 * and does not look broken — it pays one owner's takings to the other, and
 * nobody finds out until somebody reconciles a month of statements.
 *
 * So the rules are tested as rules, not sampled: every shop is checked
 * against every account, and the absence of a key is checked as carefully
 * as its presence.
 */

const VARS = [
  "STRIPE_SECRET_KEY_OWNER_A",
  "STRIPE_SECRET_KEY_OWNER_B",
  "STRIPE_WEBHOOK_SECRET_OWNER_A",
  "STRIPE_WEBHOOK_SECRET_OWNER_B",
];

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(VARS.map((v) => [v, process.env[v]]));
  for (const v of VARS) delete process.env[v];
});

afterEach(() => {
  for (const [v, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[v];
    else process.env[v] = value;
  }
});

describe("which account a shop belongs to", () => {
  it("puts New Brunswick with owner A and the other two with owner B", () => {
    expect(accountForStore("new-brunswick")).toBe("owner-a");
    expect(accountForStore("sayreville")).toBe("owner-b");
    expect(accountForStore("paterson")).toBe("owner-b");
  });

  it("gives every shop in stores.ts an account", () => {
    for (const shop of STORES) {
      expect(accountForStore(shop.slug), shop.slug).not.toBeNull();
    }
  });

  /*
   * storeBySlug falls back to New Brunswick for an unknown slug, which is
   * right when it is choosing a menu and catastrophic here: a typo would
   * quietly pay somebody else's money into the first owner's account.
   */
  it("refuses a slug that is not a shop, rather than falling back", () => {
    expect(accountForStore("not-a-shop")).toBeNull();
    expect(accountForStore("")).toBeNull();
    expect(accountForStore("NEW-BRUNSWICK")).toBeNull();
  });
});

describe("finding the key", () => {
  it("reads the variable named after the account", () => {
    expect(secretKeyVar("owner-a")).toBe("STRIPE_SECRET_KEY_OWNER_A");
    expect(secretKeyVar("owner-b")).toBe("STRIPE_SECRET_KEY_OWNER_B");
    expect(webhookSecretVar("owner-a")).toBe("STRIPE_WEBHOOK_SECRET_OWNER_A");
  });

  it("gives each shop its own owner's key", () => {
    process.env.STRIPE_SECRET_KEY_OWNER_A = "sk_test_aaa";
    process.env.STRIPE_SECRET_KEY_OWNER_B = "sk_test_bbb";

    expect(secretKeyForStore("new-brunswick")).toBe("sk_test_aaa");
    expect(secretKeyForStore("sayreville")).toBe("sk_test_bbb");
    expect(secretKeyForStore("paterson")).toBe("sk_test_bbb");
  });

  /*
   * The rule that matters most. Owner B's shops must take no payment at
   * all until owner B has handed over a key — never owner A's.
   */
  it("NEVER falls back to the other owner's key", () => {
    process.env.STRIPE_SECRET_KEY_OWNER_A = "sk_test_aaa";
    // owner B deliberately unset

    expect(secretKeyForStore("sayreville")).toBeNull();
    expect(secretKeyForStore("paterson")).toBeNull();
    expect(stripeConfiguredForStore("sayreville")).toBe(false);
    expect(stripeConfiguredForStore("paterson")).toBe(false);

    // And owner A is unaffected by the other being missing.
    expect(stripeConfiguredForStore("new-brunswick")).toBe(true);
  });

  it("treats a half-filled variable as no key at all", () => {
    for (const bad of ["", "   ", "pk_test_wrong_kind_of_key", "TODO", "whsec_oops"]) {
      process.env.STRIPE_SECRET_KEY_OWNER_A = bad;
      expect(secretKeyForStore("new-brunswick"), bad).toBeNull();
    }
  });

  /*
   * Stripe hands out restricted keys now, and the owner was given one.
   * They are the better kind to use here — scoped to the two endpoints
   * this integration calls and useless for anything else — so they have
   * to be accepted, while a publishable key still must not be.
   */
  it("accepts a restricted key as well as a secret one", () => {
    process.env.STRIPE_SECRET_KEY_OWNER_A = "rk_live_restricted";
    expect(secretKeyForStore("new-brunswick")).toBe("rk_live_restricted");
    expect(stripeConfiguredForStore("new-brunswick")).toBe(true);

    process.env.STRIPE_SECRET_KEY_OWNER_A = "sk_live_standard";
    expect(secretKeyForStore("new-brunswick")).toBe("sk_live_standard");
  });

  it("still refuses a publishable key, which is the easy one to paste by mistake", () => {
    process.env.STRIPE_SECRET_KEY_OWNER_A = "pk_live_definitely_wrong";
    expect(secretKeyForStore("new-brunswick")).toBeNull();
  });

  it("takes no payment anywhere when nothing is configured", () => {
    for (const shop of STORES) {
      expect(stripeConfiguredForStore(shop.slug), shop.slug).toBe(false);
    }
  });

  it("ignores a webhook secret too short to be one", () => {
    process.env.STRIPE_WEBHOOK_SECRET_OWNER_A = "whsec_x";
    expect(webhookSecretForAccount("owner-a")).toBeNull();

    process.env.STRIPE_WEBHOOK_SECRET_OWNER_A = "whsec_long_enough_to_be_real";
    expect(webhookSecretForAccount("owner-a")).toBe("whsec_long_enough_to_be_real");
  });
});

describe("one owner's Stripe cannot touch the other's orders", () => {
  /*
   * A valid signature proves WHO sent an event, never that the event was
   * theirs to send. Without this guard, anybody holding owner B's signing
   * secret could mark New Brunswick's orders paid — and the food would go
   * out with nothing banked for it.
   */
  it("matches each account to its own shops and no others", () => {
    expect(accountOwnsStore("owner-a", "new-brunswick")).toBe(true);
    expect(accountOwnsStore("owner-a", "sayreville")).toBe(false);
    expect(accountOwnsStore("owner-a", "paterson")).toBe(false);

    expect(accountOwnsStore("owner-b", "sayreville")).toBe(true);
    expect(accountOwnsStore("owner-b", "paterson")).toBe(true);
    expect(accountOwnsStore("owner-b", "new-brunswick")).toBe(false);
  });

  it("owns nothing it does not recognise", () => {
    expect(accountOwnsStore("owner-a", "not-a-shop")).toBe(false);
    expect(accountOwnsStore("owner-b", "")).toBe(false);
  });

  it("covers every shop exactly once between the two accounts", () => {
    for (const shop of STORES) {
      const owners = (["owner-a", "owner-b"] as const).filter((a) =>
        accountOwnsStore(a, shop.slug),
      );
      expect(owners, shop.slug).toHaveLength(1);
    }
  });
});

describe("what counts as an account", () => {
  it("accepts the two that exist and nothing else", () => {
    expect(isStripeAccount("owner-a")).toBe(true);
    expect(isStripeAccount("owner-b")).toBe(true);
    expect(isStripeAccount("owner-c")).toBe(false);
    expect(isStripeAccount("new-brunswick")).toBe(false);
    expect(isStripeAccount("")).toBe(false);
  });
});
