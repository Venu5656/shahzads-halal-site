import { describe, expect, it } from "vitest";
import {
  MIN_REDEEM_SUBTOTAL_CENTS,
  REDEEM_THRESHOLD_POINTS,
  hasQualifyingItem,
  pointsForSpend,
  pointsUntilReward,
  redeem,
  redeemEligibility,
  reverseForRefund,
  rewardValueCents,
} from "@/lib/loyalty/rules";

describe("earning", () => {
  it("gives a point per whole dollar and ignores the cents", () => {
    expect(pointsForSpend(2000)).toBe(20);
    expect(pointsForSpend(1299)).toBe(12);
    expect(pointsForSpend(99)).toBe(0);
  });

  it("earns on what was actually paid, not the menu price", () => {
    // The owner's example: a $30 basket with a $10 reward earns 20, not 30.
    expect(pointsForSpend(3000 - 1000)).toBe(20);
  });

  it("ignores tax", () => {
    // "for 10$ order and after tax 12$ but the points he get only for 10$".
    expect(pointsForSpend(1000)).toBe(10);
  });

  it("earns nothing on an order the points paid for entirely", () => {
    expect(pointsForSpend(0)).toBe(0);
    expect(pointsForSpend(-500)).toBe(0);
  });
});

describe("what a balance is worth", () => {
  it("is ten cents a point", () => {
    expect(rewardValueCents(100)).toBe(1000); // $10
    expect(rewardValueCents(150)).toBe(1500); // $15 — the owner's own example
    expect(rewardValueCents(230)).toBe(2300);
  });

  it("counts down to the next reward", () => {
    expect(pointsUntilReward(50)).toBe(50);
    expect(pointsUntilReward(100)).toBe(0);
    expect(pointsUntilReward(250)).toBe(0);
  });
});

describe("eligibility", () => {
  const food = ["platters"];

  it("refuses below the threshold", () => {
    expect(redeemEligibility({ balance: 99, subtotalCents: 5000, categorySlugs: food })).toEqual({
      ok: false,
      reason: "below-threshold",
    });
  });

  it("allows exactly at the threshold", () => {
    expect(
      redeemEligibility({
        balance: REDEEM_THRESHOLD_POINTS,
        subtotalCents: 5000,
        categorySlugs: food,
      }),
    ).toEqual({ ok: true });
  });

  it("measures the $12 minimum BEFORE the discount", () => {
    // A $12 basket must qualify even though $10 off would take it to $2 —
    // otherwise the minimum would fail its own test.
    expect(
      redeemEligibility({
        balance: 100,
        subtotalCents: MIN_REDEEM_SUBTOTAL_CENTS,
        categorySlugs: food,
      }),
    ).toEqual({ ok: true });
    expect(
      redeemEligibility({ balance: 100, subtotalCents: 1199, categorySlugs: food }),
    ).toEqual({ ok: false, reason: "below-minimum-order" });
  });

  it("lets a gyro plus a side qualify", () => {
    // The owner's example: a $10 gyro with fries added gets the discount.
    expect(
      redeemEligibility({ balance: 100, subtotalCents: 1250, categorySlugs: ["gyros", "sides"] }),
    ).toEqual({ ok: true });
  });

  it("lets three sides qualify on their own", () => {
    expect(
      redeemEligibility({
        balance: 100,
        subtotalCents: 1300,
        categorySlugs: ["sides", "sides", "sides"],
      }),
    ).toEqual({ ok: true });
  });

  it("refuses a basket of only soda and dessert", () => {
    expect(
      redeemEligibility({
        balance: 500,
        subtotalCents: 3000,
        categorySlugs: ["beverages", "desserts-and-sweets"],
      }),
    ).toEqual({ ok: false, reason: "no-qualifying-item" });
  });

  it("allows soda and dessert as long as there is food too", () => {
    expect(
      redeemEligibility({
        balance: 100,
        subtotalCents: 3000,
        categorySlugs: ["beverages", "desserts-and-sweets", "platters"],
      }),
    ).toEqual({ ok: true });
  });

  it("treats sauces alone as not food", () => {
    expect(hasQualifyingItem(["extra-sauces"])).toBe(false);
    expect(hasQualifyingItem(["extra-sauces", "wings"])).toBe(true);
  });
});

describe("redeeming", () => {
  it("spends the whole balance when the basket can absorb it", () => {
    expect(redeem(100, 3000)).toEqual({
      discountCents: 1000,
      pointsSpent: 100,
      balanceAfter: 0,
    });
  });

  it("caps at the subtotal and carries the rest — the owner's 200-point case", () => {
    // 200 points is $20. Spent on a $15 platter: $15 off, 150 points used,
    // 50 points (= $5) carried.
    expect(redeem(200, 1500)).toEqual({
      discountCents: 1500,
      pointsSpent: 150,
      balanceAfter: 50,
    });
  });

  it("never burns value on a small basket", () => {
    // 300 points against a $15 gyro keeps 150 rather than zeroing.
    const r = redeem(300, 1500);
    expect(r.discountCents).toBe(1500);
    expect(r.balanceAfter).toBe(150);
    expect(rewardValueCents(r.balanceAfter)).toBe(1500);
  });

  it("rounds points up on a .99 basket, in the shop's favour by a cent", () => {
    const r = redeem(200, 1299);
    expect(r.discountCents).toBe(1299);
    expect(r.pointsSpent).toBe(130); // 129.9 rounded up
    expect(r.balanceAfter).toBe(70);
  });

  it("never spends more points than the customer has", () => {
    const r = redeem(100, 99_999);
    expect(r.pointsSpent).toBe(100);
    expect(r.discountCents).toBe(1000);
    expect(r.balanceAfter).toBe(0);
  });

  it("can take the basket to zero", () => {
    const r = redeem(130, 1300);
    expect(r.discountCents).toBe(1300);
    expect(r.balanceAfter).toBe(0);
  });
});

describe("refunds move the balance twice", () => {
  it("returns a simple order to where it started — the 60/80/60 case", () => {
    // Balance 60, $20 order earns 20 → 80. Refunded → back to 60.
    expect(reverseForRefund({ balance: 80, pointsEarned: 20, pointsSpent: 0 })).toEqual({
      clawback: 20,
      restore: 0,
      balanceAfter: 60,
    });
  });

  it("restores a redemption — the four-platter case", () => {
    // 200 points, redeems $20 on a $60 basket (spends 200), pays $40, earns 40.
    // Balance is 40 when staff cancel it for an out-of-stock platter.
    // Without the restore the customer loses 200 points on the shop's mistake.
    expect(reverseForRefund({ balance: 40, pointsEarned: 40, pointsSpent: 200 })).toEqual({
      clawback: 40,
      restore: 200,
      balanceAfter: 200,
    });
  });

  it("never leaves a negative balance", () => {
    // Earned 20, then spent them on something else before the refund landed.
    expect(reverseForRefund({ balance: 0, pointsEarned: 20, pointsSpent: 0 })).toEqual({
      clawback: 0,
      restore: 0,
      balanceAfter: 0,
    });
  });

  it("claws back only what is left when the balance has been partly spent", () => {
    const r = reverseForRefund({ balance: 5, pointsEarned: 20, pointsSpent: 0 });
    expect(r.clawback).toBe(5);
    expect(r.balanceAfter).toBe(0);
  });

  it("restores points even when there is no money to refund", () => {
    // A $0 order, paid for entirely with points. Nothing to return to the card,
    // but the points must come back or they paid for nothing.
    expect(reverseForRefund({ balance: 0, pointsEarned: 0, pointsSpent: 130 })).toEqual({
      clawback: 0,
      restore: 130,
      balanceAfter: 130,
    });
  });
});

describe("a full lifecycle", () => {
  it("runs earn → redeem → carry → refund and lands where it should", () => {
    let balance = 0;

    // Nine $20 orders: 180 points.
    for (let i = 0; i < 9; i += 1) balance += pointsForSpend(2000);
    expect(balance).toBe(180);

    // A tenth $20 order crosses nothing new — it just earns.
    balance += pointsForSpend(2000);
    expect(balance).toBe(200);

    // Next order, a $15 platter. Eligible, and the cap applies.
    expect(redeemEligibility({ balance, subtotalCents: 1500, categorySlugs: ["platters"] })).toEqual(
      { ok: true },
    );
    const r = redeem(balance, 1500);
    balance = r.balanceAfter;
    expect(r.discountCents).toBe(1500);
    expect(balance).toBe(50);

    // It earned nothing: $15 subtotal less a $15 discount is $0 paid.
    const earned = pointsForSpend(1500 - r.discountCents);
    expect(earned).toBe(0);
    balance += earned;
    expect(balance).toBe(50);

    // The carried 50 is real but not yet spendable.
    expect(rewardValueCents(balance)).toBe(500);
    expect(redeemEligibility({ balance, subtotalCents: 3000, categorySlugs: ["platters"] })).toEqual(
      { ok: false, reason: "below-threshold" },
    );
    expect(pointsUntilReward(balance)).toBe(50);

    // That platter is then refunded. The 150 spent come back.
    const reversal = reverseForRefund({ balance, pointsEarned: earned, pointsSpent: r.pointsSpent });
    expect(reversal.balanceAfter).toBe(200);
  });
});
