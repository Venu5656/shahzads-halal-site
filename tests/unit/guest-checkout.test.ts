import { describe, expect, it } from "vitest";
import { guestDetailsSchema } from "@/lib/auth/guest";
import { rewardStanding, pointsOutOf } from "@/lib/loyalty/words";
import { REDEEM_THRESHOLD_POINTS } from "@/lib/loyalty/rules";

/**
 * The rules a guest checkout rests on.
 *
 * `resolveGuest` itself talks to the database and is covered by walking the
 * flow; what is worth pinning here is the shape of what reaches it, because
 * every one of these normalisations is the difference between one customer
 * and two.
 */
describe("guest details", () => {
  const good = { name: "Imran K", email: "Imran@Example.COM", phone: "(732) 555-0123" };

  it("lower-cases the address, so one person is not two accounts", () => {
    const parsed = guestDetailsSchema.parse(good);
    expect(parsed.email).toBe("imran@example.com");
  });

  it("stores the number in E.164, however it was typed", () => {
    for (const typed of ["(732) 555-0123", "732-555-0123", "7325550123", "+1 732 555 0123"]) {
      expect(guestDetailsSchema.parse({ ...good, phone: typed }).phone).toBe("+17325550123");
    }
  });

  it("trims the name but keeps it as written", () => {
    expect(guestDetailsSchema.parse({ ...good, name: "  Abdul  " }).name).toBe("Abdul");
  });

  it("refuses what the kitchen could not use", () => {
    expect(guestDetailsSchema.safeParse({ ...good, name: "   " }).success).toBe(false);
    expect(guestDetailsSchema.safeParse({ ...good, name: "123" }).success).toBe(false);
    expect(guestDetailsSchema.safeParse({ ...good, email: "not-an-address" }).success).toBe(false);
    expect(guestDetailsSchema.safeParse({ ...good, phone: "555" }).success).toBe(false);
  });
});

describe("what we tell someone about their points", () => {
  it("never offers money that cannot be spent", () => {
    // The trap this guards: a carried remainder is below the threshold by
    // definition, so a balance with real cash value sits here most of the
    // time. Saying "$4 off" would be refused at the till.
    for (const balance of [1, 40, REDEEM_THRESHOLD_POINTS - 1]) {
      const standing = rewardStanding(balance);
      expect(standing.unlocked).toBe(false);
      expect(standing.headline).not.toMatch(/waiting to be used/);
      expect(standing.headline).toMatch(/from \$10\.00 off$/);
    }
  });

  it("turns an empty balance into a start rather than a lack", () => {
    const cold = rewardStanding(0);
    expect(cold.headline).toMatch(/first points/i);
    expect(cold.progress).toBe(0);

    // With an order on screen it says what that order does for them.
    const withOrder = rewardStanding(0, 12);
    expect(withOrder.headline).toContain("12 points");
    expect(withOrder.progress).toBeCloseTo(0.12);
  });

  it("says what is there once a reward is unlocked", () => {
    const rich = rewardStanding(200);
    expect(rich.unlocked).toBe(true);
    expect(rich.headline).toBe("$20.00 waiting to be used");
    expect(rich.progress).toBe(1);
  });

  it("caps the fraction, because the card shows it as x/100", () => {
    expect(pointsOutOf(13)).toBe("13/100");
    expect(pointsOutOf(0)).toBe("0/100");
    expect(pointsOutOf(250)).toBe("100/100");
  });
});
