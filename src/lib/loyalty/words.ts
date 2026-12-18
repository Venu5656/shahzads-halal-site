import { formatCents } from "@/lib/money";
import {
  REDEEM_THRESHOLD_POINTS,
  pointsUntilReward,
  rewardValueCents,
} from "./rules";

/**
 * What to tell somebody about their points.
 *
 * One place, because the same fact is stated on the account card, at the
 * checkout and in the basket, and three hand-written versions of it drift
 * apart — which matters more here than it looks. Points are the one thing on
 * this site a customer tracks between visits, and a number that is phrased
 * encouragingly in one place and bluntly in another reads as two different
 * schemes.
 *
 * **Never promises money that cannot be spent.** Below the threshold the
 * points have a real cash value and no way to use it, so the sentence is
 * about the distance left, never "$4 available" — a figure that looks
 * spendable and is refused at the till reads as a broken site, and a carried
 * remainder is below the threshold by definition.
 */

export type RewardStanding = {
  /** Lead line. Short enough to sit on one row of a phone. */
  headline: string;
  /** The why, or the catch. Null when the headline says everything. */
  detail: string | null;
  /** 0 to 1, for a progress bar. 1 once a reward is sitting there. */
  progress: number;
  /** True when there is something to spend right now. */
  unlocked: boolean;
};

export function rewardStanding(
  balance: number,
  /**
   * Points the order being looked at will add, when there is one. It turns
   * "you have none" into "this one starts you off", which is the whole
   * difference between a scheme somebody joins and one they ignore.
   */
  earning?: number,
): RewardStanding {
  const rewardAt = formatCents(rewardValueCents(REDEEM_THRESHOLD_POINTS));

  if (balance >= REDEEM_THRESHOLD_POINTS) {
    return {
      headline: `${formatCents(rewardValueCents(balance))} waiting to be used`,
      detail: "Take it off this order, or let it keep building. Nothing expires.",
      progress: 1,
      unlocked: true,
    };
  }

  if (balance === 0) {
    return {
      headline: earning
        ? `This order starts you off — ${earning} points`
        : "Your first points are one order away",
      detail: `A point for every dollar. ${REDEEM_THRESHOLD_POINTS} of them is ${rewardAt} off.`,
      progress: earning ? Math.min(1, earning / REDEEM_THRESHOLD_POINTS) : 0,
      unlocked: false,
    };
  }

  const toGo = pointsUntilReward(balance);
  return {
    headline: `${toGo} ${toGo === 1 ? "point" : "points"} from ${rewardAt} off`,
    detail: earning
      ? `You have ${balance}. This order adds ${earning}.`
      : `You have ${balance}. Nothing expires, so they keep adding up.`,
    progress: balance / REDEEM_THRESHOLD_POINTS,
    unlocked: false,
  };
}

/** "13/100", for the card. */
export function pointsOutOf(balance: number): string {
  return `${Math.min(balance, REDEEM_THRESHOLD_POINTS)}/${REDEEM_THRESHOLD_POINTS}`;
}
