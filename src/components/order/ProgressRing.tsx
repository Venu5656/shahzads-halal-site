export { atShopClock } from "@/lib/hours";

/**
 * How far along, as a ring with a time in it.
 *
 * The one thing somebody wants from this page is an answer to "how long",
 * and they want it from across a room with the phone on a table. So the
 * number is the biggest thing on the screen and the ring is the only moving
 * part — a bar of text saying READY IN 12 MINUTES reads as a notification,
 * which is the sort of thing people swipe away without reading.
 *
 * SVG with no script. The arc is a stroke-dasharray on a circle, which the
 * browser draws at whatever size the ring ends up; the fraction is worked
 * out on the server from the order's own timestamps, so there is nothing to
 * hydrate and nothing that can disagree with the figure printed inside it.
 *
 * The page reloads itself every twenty seconds, which is how the ring moves.
 */
export function ProgressRing({
  fraction,
  headline,
  caption,
}: {
  /** 0 to 1. Clamped, because a late order should not wind the ring twice. */
  fraction: number;
  /** The big word in the middle: "12 min", "Ready", "Collected". */
  headline: string;
  caption: string;
}) {
  const safe = Math.max(0, Math.min(1, fraction));
  const r = 54;
  const circumference = 2 * Math.PI * r;

  return (
    <div className="relative grid aspect-square w-full max-w-[230px] place-items-center">
      <svg viewBox="0 0 128 128" className="absolute inset-0 size-full -rotate-90">
        <circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke="var(--line)"
          strokeWidth="7"
        />
        <circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${circumference * safe} ${circumference}`}
        />
      </svg>

      <div className="relative text-center">
        <p className="kuro-serif text-[38px] leading-none">{headline}</p>
        <p className="kuro-label mt-2.5">{caption}</p>
      </div>
    </div>
  );
}
