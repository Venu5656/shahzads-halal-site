import { describe, expect, it } from "vitest";
import {
  LAST_ORDER_BEFORE_CLOSE_MINUTES,
  PAYMENT_WINDOW_MINUTES,
  PICKUP_LEAD_MINUTES,
  orderingStatus,
} from "@/lib/hours";

/**
 * The two clocks that decide whether an order may exist.
 *
 * One stops the kitchen being handed food it cannot cook before closing;
 * the other stops an unpaid order holding a place forever. Both are
 * numbers somebody will want to change, so what matters is that the rest
 * of the system reads them from here rather than repeating them.
 */
describe("the two deadlines", () => {
  it("stops online orders fifteen minutes before the shutters", () => {
    expect(LAST_ORDER_BEFORE_CLOSE_MINUTES).toBe(15);

    // Wednesday 2:44 AM is Tuesday's service day, one minute inside the line.
    const inTime = orderingStatus({ d: 3, h: 2, m: 44, s: 0 });
    expect(inTime.canOrder).toBe(true);

    const tooLate = orderingStatus({ d: 3, h: 2, m: 46, s: 0 });
    expect(tooLate.canOrder).toBe(false);
    if (!tooLate.canOrder) expect(tooLate.reason).toBe("cutoff");
  });

  it("gives five minutes to pay, not half an hour", () => {
    // The window the checkout counts down and the sweep enforces. Thirty
    // was the old value and nothing ever collected them.
    expect(PAYMENT_WINDOW_MINUTES).toBe(5);
  });

  it("leaves less slack than the kitchen needs, on purpose", () => {
    // The last order of the night is one the shop expects to still be
    // finishing as it closes — not one that must be out of the door by
    // three. If this ever inverts, somebody has misread the intent.
    expect(LAST_ORDER_BEFORE_CLOSE_MINUTES).toBeLessThan(PICKUP_LEAD_MINUTES);
  });
});
