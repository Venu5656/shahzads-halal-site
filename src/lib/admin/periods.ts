/**
 * The date filter, in trading nights rather than calendar days.
 *
 * The kitchen shuts at 3 AM, so an order at 01:30 on Saturday belongs to
 * Friday's takings. Every order already carries that answer in its
 * `serviceDay` column, written once when the order was placed — so a
 * period here is nothing more cunning than two date strings, and "last 7
 * days" cannot drift because somebody changed the opening hours later.
 *
 * This matters more than it sounds. The owner compares these figures to
 * DoorDash's, and DoorDash splits on midnight: every busy Friday night
 * shows there as a decent Friday and a mysterious quiet Saturday morning.
 * Ours keeps the night in one piece, which is how the shop thinks about it.
 *
 * Pure. No database, no clock of its own — the caller passes today in, so
 * the tests do not have to wait until Tuesday.
 */

export const PERIODS = ["today", "yesterday", "last7", "last30", "custom"] as const;
export type PeriodKey = (typeof PERIODS)[number];

export type Period = {
  key: PeriodKey;
  label: string;
  /** First trading night in the window, as YYYY-MM-DD. */
  from: string;
  /** Last trading night, inclusive. */
  to: string;
};

/** The equal-length window immediately before, for the comparison arrows. */
export type Comparison = { from: string; to: string; label: string };

export function isPeriodKey(value: unknown): value is PeriodKey {
  return typeof value === "string" && (PERIODS as readonly string[]).includes(value);
}

/** YYYY-MM-DD, shifted by whole days. Parsed as UTC so no zone can shift it. */
export function shiftDay(day: string, by: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const at = new Date(Date.UTC(y, m - 1, d));
  at.setUTCDate(at.getUTCDate() + by);
  return at.toISOString().slice(0, 10);
}

/** Nights between two days, inclusive of both ends. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

/** Every night in the window, oldest first — so a quiet night is a zero, not a gap. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  const total = daysBetween(from, to);
  for (let i = 0; i < total; i += 1) out.push(shiftDay(from, i));
  return out;
}

const VALID_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Turn what is in the URL into a window.
 *
 * Anything unparseable falls back to the last 30 nights rather than
 * erroring: this is a dashboard reached by a link somebody may have
 * edited or bookmarked from an older version, and the right response to a
 * bad query string is the default view, not a stack trace.
 */
export function resolvePeriod(
  key: string | undefined,
  today: string,
  custom?: { from?: string; to?: string },
): Period {
  switch (key) {
    case "today":
      return { key: "today", label: "Today", from: today, to: today };

    case "yesterday": {
      const day = shiftDay(today, -1);
      return { key: "yesterday", label: "Yesterday", from: day, to: day };
    }

    case "last7":
      return { key: "last7", label: "Last 7 days", from: shiftDay(today, -6), to: today };

    case "custom": {
      const from = custom?.from;
      const to = custom?.to;
      if (from && to && VALID_DAY.test(from) && VALID_DAY.test(to)) {
        // Accept the two ends either way round rather than showing nothing.
        const [a, b] = from <= to ? [from, to] : [to, from];
        return { key: "custom", label: `${a} to ${b}`, from: a, to: b };
      }
      break;
    }
  }

  return { key: "last30", label: "Last 30 days", from: shiftDay(today, -29), to: today };
}

/**
 * The window before this one, the same length.
 *
 * "Last 7 days" compares against the 7 before it, so a Saturday is always
 * weighed against a Saturday. Comparing against a different number of
 * nights would make every arrow a lie about length rather than about
 * trade.
 */
export function previousPeriod(period: Period): Comparison {
  const length = daysBetween(period.from, period.to);
  const to = shiftDay(period.from, -1);
  const from = shiftDay(to, -(length - 1));
  return {
    from,
    to,
    label: length === 1 ? "the night before" : `the previous ${length} nights`,
  };
}

/**
 * The change between two figures, or null when there is nothing to compare.
 *
 * Null when the earlier figure is zero. A jump from nothing to something
 * is not a percentage — it is infinity, and every dashboard that prints
 * "+∞%" or quietly renders "+100%" is lying about the one case where the
 * reader most needs the truth. The screen says "nothing to compare"
 * instead, which is both honest and, on a shop in its first week, the
 * commonest answer.
 */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}
