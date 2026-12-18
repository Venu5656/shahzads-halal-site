/**
 * The loyalty rules, as the owner settled them.
 *
 * Pure arithmetic and pure decisions — no database, no session, no clock. The
 * rules are in docs/LOYALTY-RULES.md; if that file and this one disagree, this
 * one is wrong.
 *
 * Everything is in whole points and whole cents. There are no fractional points
 * anywhere, because a balance that cannot be written down exactly is a balance
 * somebody will eventually dispute.
 */

/** A dollar spent earns a point. */
export const POINTS_PER_DOLLAR = 1;

/** Ten points are worth a dollar, so one point is ten cents. */
export const CENTS_PER_POINT = 10;

/** Nothing can be redeemed below this. 100 points = $10. */
export const REDEEM_THRESHOLD_POINTS = 100;

/** A reward cannot be spent on a basket smaller than this, before the discount. */
export const MIN_REDEEM_SUBTOTAL_CENTS = 1_200;

/**
 * Sections that do not, on their own, make an order eligible for a reward.
 *
 * The owner's rule: "the cart must contain food apart from the beverages and
 * desserts". Sides deliberately DO count — a $10 gyro with fries qualifies, and
 * so do three sides on their own, which he confirmed.
 *
 * "extra-sauces" is kept although no dish carries that slug any more — the
 * six pots moved into Sides when the section was folded away. It stays
 * because the inference behind it still holds (a cup of sauce is not a
 * meal), so if the section ever comes back the rule comes back with it. The
 * practical effect of the move is that a basket of nothing but sauce pots
 * now counts as food; reaching the $12 minimum that way takes sixteen of
 * them, which is not a loophole anybody is going to walk through.
 */
export const NON_QUALIFYING_CATEGORY_SLUGS: readonly string[] = [
  "beverages",
  "desserts-and-sweets",
  "extra-sauces",
];

export function isQualifyingCategory(slug: string): boolean {
  return !NON_QUALIFYING_CATEGORY_SLUGS.includes(slug);
}

/** Does this basket contain anything that counts as food? */
export function hasQualifyingItem(categorySlugs: readonly string[]): boolean {
  return categorySlugs.some(isQualifyingCategory);
}

/**
 * Points earned by an order.
 *
 * Measured on the **pre-tax, post-discount** subtotal: you earn on what you
 * actually spent, so a $30 basket with a $10 reward on it earns 20, not 30.
 * Tax never earns — a $10 order that totals $12 after tax still earns 10.
 *
 * Whole dollars only, rounded down. $12.99 earns 12.
 */
export function pointsForSpend(paidSubtotalCents: number): number {
  if (paidSubtotalCents <= 0) return 0;
  return Math.floor(paidSubtotalCents / 100) * POINTS_PER_DOLLAR;
}

/** What a balance is worth, in cents, ignoring whether it may be spent yet. */
export function rewardValueCents(points: number): number {
  return Math.max(0, points) * CENTS_PER_POINT;
}

/** How many more points until the next reward unlocks. */
export function pointsUntilReward(balance: number): number {
  return Math.max(0, REDEEM_THRESHOLD_POINTS - Math.max(0, balance));
}

export type RedeemRefusal =
  | "below-threshold"
  | "below-minimum-order"
  | "no-qualifying-item"
  | "nothing-to-discount";

export type RedeemEligibility = { ok: true } | { ok: false; reason: RedeemRefusal };

/**
 * May this balance be spent on this basket?
 *
 * The order of these checks is the order the customer should hear about them,
 * cheapest objection first.
 */
export function redeemEligibility(input: {
  balance: number;
  subtotalCents: number;
  categorySlugs: readonly string[];
}): RedeemEligibility {
  if (input.balance < REDEEM_THRESHOLD_POINTS) return { ok: false, reason: "below-threshold" };
  if (input.subtotalCents <= 0) return { ok: false, reason: "nothing-to-discount" };
  // Measured BEFORE the discount, or a $12 basket with $10 off would fail its
  // own minimum.
  if (input.subtotalCents < MIN_REDEEM_SUBTOTAL_CENTS) {
    return { ok: false, reason: "below-minimum-order" };
  }
  if (!hasQualifyingItem(input.categorySlugs)) return { ok: false, reason: "no-qualifying-item" };
  return { ok: true };
}

export type Redemption = {
  /** Money off, in cents, before tax. */
  discountCents: number;
  /** Points consumed. Never more than the balance. */
  pointsSpent: number;
  /** What is left afterwards, and carries to the next order. */
  balanceAfter: number;
};

/**
 * Spend as much of the balance as this basket can absorb.
 *
 * **Capped at the subtotal, with the remainder carried.** A customer sitting on
 * 300 points who redeems against a $15 platter spends 150 and keeps 150; the
 * alternative — zeroing the balance — would burn $15 of their money silently,
 * which is the version the owner rejected.
 *
 * `pointsSpent` rounds UP, so a $12.99 discount costs 130 points ($13.00 of
 * value) rather than 129.9. The one cent is in the shop's favour and is the
 * price of keeping points whole. Rounding down instead would hand out a
 * fraction of a cent of free discount on most baskets, which is the same
 * problem pointing the other way.
 */
export function redeem(balance: number, subtotalCents: number): Redemption {
  const available = rewardValueCents(balance);
  const discountCents = Math.max(0, Math.min(available, subtotalCents));
  const pointsSpent = Math.min(balance, Math.ceil(discountCents / CENTS_PER_POINT));
  return { discountCents, pointsSpent, balanceAfter: balance - pointsSpent };
}

/**
 * What a refund does to the balance.
 *
 * Two movements, not one — this is the rule most likely to be got wrong, and
 * getting it wrong takes a customer's saved-up reward away on an order the shop
 * itself cancelled:
 *
 *   - points the order EARNED come off. They did not spend that money.
 *   - points the order SPENT go back. They did not get the food.
 *
 * The balance floors at zero. It never goes negative: if somebody has already
 * spent the points earned on an order that is later refunded, the shop absorbs
 * it rather than leaving a customer in debt to a loyalty scheme.
 */
export function reverseForRefund(input: {
  balance: number;
  pointsEarned: number;
  pointsSpent: number;
}): { clawback: number; restore: number; balanceAfter: number } {
  // Clawback cannot take more than is actually there.
  const clawback = Math.min(Math.max(0, input.pointsEarned), Math.max(0, input.balance));
  const restore = Math.max(0, input.pointsSpent);
  return {
    clawback,
    restore,
    balanceAfter: Math.max(0, input.balance - clawback + restore),
  };
}
