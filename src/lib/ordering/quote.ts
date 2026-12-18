import { applyRatePpm } from "@/lib/money";
import { redeem, redeemEligibility, type RedeemRefusal } from "@/lib/loyalty/rules";

/**
 * What an order costs, all in.
 *
 * `priceLine` in src/lib/menu/pricing.ts prices one line. This composes the
 * lines into an order: subtotal, the loyalty reward, tax on what is left, and
 * the total to charge.
 *
 * Pure, for the same reason priceLine is: the browser runs it to show a
 * preview, and the server runs it again against rows read fresh from the
 * database, where it is the only answer that counts.
 *
 * ORDER OF OPERATIONS, which is not arbitrary:
 *   subtotal → reward comes off → tax on the remainder → total
 * A discount the shop itself gives reduces the taxable receipt, so taxing
 * before it would overcharge the customer and over-collect for the state.
 */

/** Stripe refuses a charge under 50¢. Below that an order is settled as free. */
export const STRIPE_MIN_CHARGE_CENTS = 50;

export type QuoteLine = {
  quantity: number;
  lineTotalCents: number;
  /** Bottled water is the only thing on this menu that is not taxed. */
  isTaxable: boolean;
  /** Used to decide whether a reward may be spent on this basket at all. */
  categorySlug: string;
};

export type Quote = {
  subtotalCents: number;
  /** Reward applied, in cents. Already capped at the subtotal. */
  discountCents: number;
  pointsSpent: number;
  /** Points left over, which carry to the next order. */
  pointsAfter: number;
  taxCents: number;
  totalCents: number;
  /** Points this order will earn once it is paid for. */
  pointsEarned: number;
  /**
   * True when the total came to nothing and no card will be charged.
   * These are real orders; the kitchen sees them like any other.
   */
  isFree: boolean;
  /**
   * Cents the shop absorbed to avoid a charge Stripe would reject.
   * See `settleBelowMinimum` below.
   */
  goodwillCents: number;
  /** Why a reward could not be used, when one was asked for and refused. */
  rewardRefusedBecause: RedeemRefusal | null;
};

export function quoteOrder(input: {
  lines: QuoteLine[];
  taxRatePpm: number;
  /** The customer's balance. 0 for a guest. */
  pointsBalance?: number;
  /** Whether the customer asked to spend their reward on this order. */
  useReward?: boolean;
}): Quote {
  const subtotalCents = input.lines.reduce((sum, l) => sum + l.lineTotalCents, 0);
  const taxableSubtotal = input.lines
    .filter((l) => l.isTaxable)
    .reduce((sum, l) => sum + l.lineTotalCents, 0);

  const balance = Math.max(0, input.pointsBalance ?? 0);

  // ----------------------------------------------------------------- reward
  let discountCents = 0;
  let pointsSpent = 0;
  let rewardRefusedBecause: RedeemRefusal | null = null;

  if (input.useReward) {
    const eligible = redeemEligibility({
      balance,
      subtotalCents,
      categorySlugs: input.lines.map((l) => l.categorySlug),
    });
    if (eligible.ok) {
      const r = redeem(balance, subtotalCents);
      discountCents = r.discountCents;
      pointsSpent = r.pointsSpent;
    } else {
      rewardRefusedBecause = eligible.reason;
    }
  }

  // -------------------------------------------------------------------- tax
  /*
   * The discount is spread across taxable and exempt lines in proportion to
   * what each contributes to the basket.
   *
   * The alternative — taking it all off the taxable part — would quietly
   * under-collect tax on any basket holding a bottle of water, and the
   * opposite would over-collect. Proportional is the treatment a tax authority
   * expects, and it costs four lines.
   */
  const taxableAfterDiscount =
    subtotalCents > 0
      ? taxableSubtotal - Math.round((discountCents * taxableSubtotal) / subtotalCents)
      : 0;

  const taxCents = applyRatePpm(Math.max(0, taxableAfterDiscount), input.taxRatePpm);

  // ------------------------------------------------------------------ total
  let totalCents = subtotalCents - discountCents + taxCents;
  let goodwillCents = 0;

  /*
   * A charge Stripe will not take.
   *
   * The reward is capped at the subtotal, so the total can land between 1¢ and
   * 49¢ — a 120-point balance against a $12.01 basket, for instance. Stripe
   * rejects anything under 50¢, so that order could never be paid for at all.
   *
   * The shop absorbs the remainder rather than refusing the order or quietly
   * shrinking the reward. It costs at most 49¢ and it happens rarely; the
   * alternatives are a checkout that dead-ends, or a customer told their
   * reward is worth less than the page just said it was.
   */
  if (totalCents > 0 && totalCents < STRIPE_MIN_CHARGE_CENTS) {
    goodwillCents = totalCents;
    totalCents = 0;
  }

  return {
    subtotalCents,
    discountCents,
    pointsSpent,
    pointsAfter: balance - pointsSpent,
    taxCents,
    totalCents,
    // Earned on the pre-tax subtotal after the reward: you earn on what you
    // actually spent. Goodwill is the shop's gift, so it earns nothing either.
    pointsEarned: Math.floor(Math.max(0, subtotalCents - discountCents - goodwillCents) / 100),
    isFree: totalCents === 0,
    goodwillCents,
    rewardRefusedBecause,
  };
}
