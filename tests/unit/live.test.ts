import { describe, expect, it, vi } from "vitest";
import {
  CUSTOMER_REFRESH_MS,
  KITCHEN_REFRESH_MS,
  MANAGER_REFRESH_MS,
} from "@/lib/live";

/**
 * How often the screens ask whether anything changed.
 *
 * Small numbers, but they decide two things that are easy to get wrong in
 * opposite directions: a gap too long means a ticket sits unseen while
 * somebody waits for food, and a gap too short is a request every few
 * seconds per tablet, forever, which is a real line on a hosting bill.
 */

describe("the polling intervals", () => {
  it("asks fastest where being late costs the most", () => {
    // A ticket nobody has seen is food not being cooked. The manager is
    // looking in on the night; the customer is walking to the shop.
    expect(KITCHEN_REFRESH_MS).toBeLessThanOrEqual(MANAGER_REFRESH_MS);
    expect(MANAGER_REFRESH_MS).toBeLessThanOrEqual(CUSTOMER_REFRESH_MS);
  });

  it("never polls so fast that it is a load on the shop or the bill", () => {
    for (const ms of [KITCHEN_REFRESH_MS, MANAGER_REFRESH_MS, CUSTOMER_REFRESH_MS]) {
      expect(ms).toBeGreaterThanOrEqual(5_000);
    }
  });

  /*
   * The suite itself relies on this: playwright.config.ts sets the override
   * to "0" so no screen polls while assertions run. If the parsing here
   * ever stopped honouring it, the end-to-end tests would start failing at
   * random and the cause would not be obvious.
   */
  it("is switched off by the override the test suite sets", async () => {
    const before = process.env.NEXT_PUBLIC_LIVE_REFRESH_MS;
    process.env.NEXT_PUBLIC_LIVE_REFRESH_MS = "0";
    try {
      vi.resetModules();
      const fresh = await import("@/lib/live");
      expect(fresh.KITCHEN_REFRESH_MS).toBe(0);
      expect(fresh.MANAGER_REFRESH_MS).toBe(0);
      expect(fresh.CUSTOMER_REFRESH_MS).toBe(0);
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_LIVE_REFRESH_MS;
      else process.env.NEXT_PUBLIC_LIVE_REFRESH_MS = before;
      vi.resetModules();
    }
  });

  it("ignores a value that is not a number rather than polling madly", async () => {
    const before = process.env.NEXT_PUBLIC_LIVE_REFRESH_MS;
    process.env.NEXT_PUBLIC_LIVE_REFRESH_MS = "soon";
    try {
      vi.resetModules();
      const fresh = await import("@/lib/live");
      expect(fresh.KITCHEN_REFRESH_MS).toBe(10_000);
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_LIVE_REFRESH_MS;
      else process.env.NEXT_PUBLIC_LIVE_REFRESH_MS = before;
      vi.resetModules();
    }
  });
});
