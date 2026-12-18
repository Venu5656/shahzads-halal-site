import { describe, expect, it } from "vitest";
import { STRIPE_MIN_CHARGE_CENTS, quoteOrder, type QuoteLine } from "@/lib/ordering/quote";
import { NJ_SALES_TAX_PPM } from "@/lib/money";

const food = (cents: number, qty = 1): QuoteLine => ({
  quantity: qty,
  lineTotalCents: cents,
  isTaxable: true,
  categorySlug: "platters",
});
const water = (cents: number): QuoteLine => ({
  quantity: 1,
  lineTotalCents: cents,
  isTaxable: false,
  categorySlug: "beverages",
});

const q = (lines: QuoteLine[], extra: Partial<Parameters<typeof quoteOrder>[0]> = {}) =>
  quoteOrder({ lines, taxRatePpm: NJ_SALES_TAX_PPM, ...extra });

describe("without a reward", () => {
  it("taxes the subtotal at 6.625%", () => {
    const r = q([food(2000)]);
    expect(r.subtotalCents).toBe(2000);
    expect(r.taxCents).toBe(133); // 2000 × 0.06625 = 132.5, half-up
    expect(r.totalCents).toBe(2133);
    expect(r.pointsEarned).toBe(20);
  });

  it("does not tax bottled water", () => {
    const r = q([food(2000), water(199)]);
    expect(r.subtotalCents).toBe(2199);
    // Tax is on the $20 only, not the water.
    expect(r.taxCents).toBe(133);
    expect(r.totalCents).toBe(2199 + 133);
  });

  it("earns on whole dollars of the subtotal, ignoring tax", () => {
    expect(q([food(1299)]).pointsEarned).toBe(12);
  });
});

describe("with a reward", () => {
  it("takes the reward off BEFORE tax", () => {
    // $30 basket, 100 points = $10 off. Tax must be on $20, not $30.
    const r = q([food(3000)], { pointsBalance: 100, useReward: true });
    expect(r.discountCents).toBe(1000);
    expect(r.pointsSpent).toBe(100);
    expect(r.taxCents).toBe(133); // on $20
    expect(r.totalCents).toBe(2000 + 133);
    expect(r.pointsEarned).toBe(20); // earned on $20, not $30
  });

  it("caps the reward at the subtotal and carries the rest", () => {
    // 300 points is $30, against a $15 basket.
    const r = q([food(1500)], { pointsBalance: 300, useReward: true });
    expect(r.discountCents).toBe(1500);
    expect(r.pointsSpent).toBe(150);
    expect(r.pointsAfter).toBe(150);
    expect(r.taxCents).toBe(0);
    expect(r.isFree).toBe(true);
    expect(r.pointsEarned).toBe(0);
  });

  it("spreads the discount across taxable and exempt lines", () => {
    // $20 food + $10 water = $30. A $10 reward is a third of the basket, so a
    // third comes off each side: taxable becomes 2000 − 667 = 1333.
    const r = q([food(2000), water(1000)], { pointsBalance: 100, useReward: true });
    expect(r.discountCents).toBe(1000);
    expect(r.taxCents).toBe(88); // 1333 × 0.06625 = 88.3
    expect(r.totalCents).toBe(3000 - 1000 + 88);
  });

  it("refuses a reward below the $12 minimum and says why", () => {
    const r = q([food(1100)], { pointsBalance: 500, useReward: true });
    expect(r.discountCents).toBe(0);
    expect(r.rewardRefusedBecause).toBe("below-minimum-order");
    expect(r.totalCents).toBeGreaterThan(0);
  });

  it("refuses a reward on a basket of only drinks and dessert", () => {
    const r = q(
      [water(1500), { quantity: 1, lineTotalCents: 800, isTaxable: true, categorySlug: "desserts-and-sweets" }],
      { pointsBalance: 500, useReward: true },
    );
    expect(r.rewardRefusedBecause).toBe("no-qualifying-item");
    expect(r.discountCents).toBe(0);
  });

  it("refuses below 100 points", () => {
    const r = q([food(3000)], { pointsBalance: 99, useReward: true });
    expect(r.rewardRefusedBecause).toBe("below-threshold");
  });

  it("ignores the balance entirely when the reward was not asked for", () => {
    const r = q([food(3000)], { pointsBalance: 500, useReward: false });
    expect(r.discountCents).toBe(0);
    expect(r.pointsSpent).toBe(0);
    expect(r.rewardRefusedBecause).toBeNull();
  });

  it("treats a guest as having nothing to spend", () => {
    const r = q([food(3000)], { useReward: true });
    expect(r.discountCents).toBe(0);
    expect(r.rewardRefusedBecause).toBe("below-threshold");
  });
});

describe("the charge Stripe would refuse", () => {
  it("settles a sub-50c total as free rather than dead-ending", () => {
    // 120 points is $12.00 against a $12.01 basket: 1¢ plus tax on 1¢ = 1¢.
    // Stripe rejects anything under 50¢, so this order could never be paid.
    const r = q([food(1201)], { pointsBalance: 120, useReward: true });
    expect(r.discountCents).toBe(1200);
    expect(r.goodwillCents).toBeGreaterThan(0);
    expect(r.goodwillCents).toBeLessThan(STRIPE_MIN_CHARGE_CENTS);
    expect(r.totalCents).toBe(0);
    expect(r.isFree).toBe(true);
  });

  it("never charges between 1c and 49c", () => {
    // Sweep a range of baskets against a range of balances and assert the
    // invariant directly: no quote may produce a total Stripe will reject.
    for (let subtotal = 1200; subtotal <= 1400; subtotal += 1) {
      for (const balance of [100, 110, 120, 125, 130, 140]) {
        const total = q([food(subtotal)], { pointsBalance: balance, useReward: true }).totalCents;
        expect(total === 0 || total >= STRIPE_MIN_CHARGE_CENTS).toBe(true);
      }
    }
  });

  it("leaves an ordinary total alone", () => {
    const r = q([food(3000)], { pointsBalance: 100, useReward: true });
    expect(r.goodwillCents).toBe(0);
    expect(r.isFree).toBe(false);
  });
});

describe("an empty basket", () => {
  it("quotes zero without dividing by zero", () => {
    const r = q([], { pointsBalance: 500, useReward: true });
    expect(r).toMatchObject({ subtotalCents: 0, taxCents: 0, totalCents: 0, discountCents: 0 });
    expect(Number.isNaN(r.taxCents)).toBe(false);
  });
});
