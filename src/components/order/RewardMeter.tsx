import { rewardStanding } from "@/lib/loyalty/words";

/**
 * A points balance, as a sentence and a bar.
 *
 * The bar is the point. "87 points" is a number somebody has to do arithmetic
 * on; a bar most of the way across is a thing they can see from the distance
 * they hold a phone, and it is what turns a balance into something worth
 * coming back for.
 */
export function RewardMeter({
  balance,
  earning,
  compact,
}: {
  balance: number;
  /** Points the order on screen will add, when there is one. */
  earning?: number;
  /** Inside a checkout row rather than on the account card. */
  compact?: boolean;
}) {
  const standing = rewardStanding(balance, earning);

  return (
    <div>
      <p
        className={compact ? "text-[14px] font-semibold" : "text-[16px] font-semibold"}
        style={{ color: standing.unlocked ? "var(--accent)" : "var(--ink)" }}
      >
        {standing.headline}
      </p>

      <div
        className="mt-2 h-1.5 w-full overflow-hidden rounded-full"
        style={{ background: "rgb(242 236 228 / 0.10)" }}
        role="img"
        aria-label={`${balance} of 100 points`}
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${Math.max(standing.progress * 100, standing.progress > 0 ? 4 : 0)}%`,
            background: "var(--accent)",
          }}
        />
      </div>

      {standing.detail ? (
        <p
          className={compact ? "mt-1.5 text-[12.5px]" : "mt-2 text-[13px]"}
          style={{ color: "var(--muted)" }}
        >
          {standing.detail}
        </p>
      ) : null}
    </div>
  );
}
