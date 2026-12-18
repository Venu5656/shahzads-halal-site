import { describe, expect, it } from "vitest";
import { fmtHour, nyNow, orderingStatus } from "@/lib/hours";

/**
 * The clock half of `orderingWindow`.
 *
 * The function itself reads the database for the manual pause, so what is
 * pinned here is the arithmetic it wraps — and above all that the three
 * states are distinguishable, because the customer is told a different
 * thing in each.
 */
describe("when a shop will take an order", () => {
  const at = (d: number, h: number, m: number) => ({ d, h, m, s: 0 });

  it("is open through the evening", () => {
    expect(orderingStatus(at(3, 19, 0)).canOrder).toBe(true);
  });

  it("shuts fifteen minutes before the kitchen does", () => {
    expect(orderingStatus(at(3, 2, 44)).canOrder).toBe(true);

    const late = orderingStatus(at(3, 2, 46));
    expect(late.canOrder).toBe(false);
    if (!late.canOrder) {
      // "cutoff" and "closed" read differently to a customer: one says come
      // back in the morning, the other says you have just missed it.
      expect(late.reason).toBe("cutoff");
      expect(late.lastOrderAt).not.toBeNull();
    }
  });

  it("is closed between the small hours and opening", () => {
    const shut = orderingStatus(at(3, 6, 0));
    expect(shut.canOrder).toBe(false);
    if (!shut.canOrder) {
      expect(shut.reason).toBe("closed");
      expect(fmtHour(shut.opensAt ?? 0)).toBe("10 AM");
    }
  });

  it("opens later on a Sunday, and says so", () => {
    // Sunday opens at noon, so eleven is shut and one is open.
    const sundayMorning = orderingStatus(at(0, 11, 0));
    expect(sundayMorning.canOrder).toBe(false);
    if (!sundayMorning.canOrder) expect(fmtHour(sundayMorning.opensAt ?? 0)).toBe("12 PM");
    expect(orderingStatus(at(0, 13, 0)).canOrder).toBe(true);
  });

  it("reads the clock in the shop's timezone, not the server's", () => {
    // nyNow is the only source of "now" the window uses; if it ever starts
    // answering in UTC the cutoff moves by five hours.
    const parts = nyNow(new Date("2026-12-17T20:30:00Z"));
    expect(parts.h).toBe(15);
  });
});
