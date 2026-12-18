/**
 * Opening hours, in America/New_York.
 *
 * **One table for all three shops, confirmed with the owner.** They keep the
 * same hours, so this is shared by design rather than by omission — worth
 * saying because everything else about a shop (its prices, its stock, its
 * pause switch) is per shop, and the next person to read this will wonder.
 * If one shop ever differs, these move into StoreSettings and the owner
 * needs somewhere to edit them; do not hard-code a second table here.
 *
 * Hours are expressed as decimal hours past midnight of the *service day*, so
 * a close time of 27 means 3 AM the following calendar day. This is the same
 * representation the original static homepage used.
 *
 * These times came from that homepage and have not been re-checked against
 * the shop door. Holidays are not modelled at all: on a day the shops are
 * shut, the site will take orders nobody is there to cook.
 */
export const HOURS: Readonly<Record<number, readonly [number, number]>> = {
  0: [12, 27], // Sunday
  1: [10, 27],
  2: [10, 27],
  3: [10, 27],
  4: [10, 27],
  5: [10, 27],
  6: [10, 27], // Saturday
};

export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/** Display order used by the hours list: Monday first, Sunday last. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export const STORE_TIME_ZONE = "America/New_York";

/**
 * How long the kitchen needs before an order can be collected.
 *
 * It counts from the moment a manager **confirms** the order, not from when
 * the payment clears: the card can settle while the ticket is still sitting
 * unacknowledged, and promising a pickup time from that instant would have
 * people arriving before anyone has started cooking. Checkout quotes "about 20
 * minutes from confirmation" and the real clock starts on the confirm button.
 */
export const PICKUP_LEAD_MINUTES = 20;

/**
 * Online ordering closes this many minutes before the kitchen does, so the
 * last ticket can actually be cooked and collected before the shutters come
 * down. The store closes at 3:00 AM, so the last order goes in at 2:45 AM.
 *
 * Fifteen rather than twenty, at the owner's call. It is deliberately less
 * than PICKUP_LEAD_MINUTES: the last order of the night is one the shop
 * expects to still be finishing as it closes, not one that must be out of
 * the door by three.
 */
export const LAST_ORDER_BEFORE_CLOSE_MINUTES = 15;

/**
 * How long an unpaid order holds its place before it is cancelled.
 *
 * Five minutes, which is a card payment with a fumbled CVV, not a change of
 * mind. It used to be thirty and nothing ever swept them, so abandoned
 * orders simply accumulated — and at the end of a night the kitchen could
 * not tell a ticket somebody was still paying for from one nobody would
 * ever collect.
 *
 * Short enough to be honest with the customer too: the checkout counts it
 * down in front of them rather than letting a basket quietly go stale.
 */
export const PAYMENT_WINDOW_MINUTES = 5;

export type WallClock = { d: number; h: number; m: number; s: number };

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The current wall-clock time in New Brunswick, regardless of server locale. */
export function nyNow(date: Date = new Date()): WallClock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: STORE_TIME_ZONE,
      hour12: false,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;

  return {
    d: SHORT_DAYS.indexOf(parts.weekday ?? ""),
    // Intl renders midnight as "24" in some engines with hour12:false.
    h: Number(parts.hour) % 24,
    m: Number(parts.minute),
    s: Number(parts.second),
  };
}

export function hoursFor(day: number): readonly [number, number] {
  const h = HOURS[((day % 7) + 7) % 7];
  if (!h) throw new Error(`No hours configured for day ${day}`);
  return h;
}

export type StoreStatus = {
  open: boolean;
  /** Decimal hour the store closes, when open (may exceed 24). */
  closeAt: number | null;
  /** Decimal hour the store opens today, when closed. */
  openAt: number | null;
  /** The day whose hours are currently in force (yesterday during the 12–3 AM tail). */
  serviceDay: number;
  /** Hours left until close (open) or until open (closed), in decimal hours. */
  hoursUntilChange: number;
};

/** Is the store open at this wall-clock moment, and until/from when? */
export function storeStatus(now: WallClock): StoreStatus {
  const t = now.h + now.m / 60;
  const today = hoursFor(now.d);
  const yesterday = hoursFor(now.d + 6);
  const yesterdayTail = yesterday[1] - 24;

  if (t < yesterdayTail) {
    return {
      open: true,
      closeAt: yesterdayTail,
      openAt: null,
      serviceDay: (now.d + 6) % 7,
      hoursUntilChange: yesterdayTail - t,
    };
  }

  if (t >= today[0]) {
    return {
      open: true,
      closeAt: today[1],
      openAt: null,
      serviceDay: now.d,
      hoursUntilChange: today[1] - t,
    };
  }

  return {
    open: false,
    closeAt: null,
    openAt: today[0],
    serviceDay: now.d,
    hoursUntilChange: today[0] - t,
  };
}

export type OrderingStatus =
  | { canOrder: true; lastOrderAt: number; minutesLeft: number }
  | {
      canOrder: false;
      /** `closed` — the kitchen is shut. `cutoff` — open, but too late to cook. */
      reason: "closed" | "cutoff";
      /** When ordering resumes, as a decimal hour, or null if unknown. */
      opensAt: number | null;
      lastOrderAt: number | null;
    };

/**
 * May an order be placed right now?
 *
 * Deliberately distinct from `storeStatus`: the counter is still open between
 * 2:40 and 3:00 AM, but the website stops taking orders, because a ticket
 * placed at 2:58 cannot be cooked and collected by three.
 */
export function orderingStatus(now: WallClock): OrderingStatus {
  const status = storeStatus(now);
  const t = now.h + now.m / 60;
  const cutoff = LAST_ORDER_BEFORE_CLOSE_MINUTES / 60;

  if (!status.open) {
    return {
      canOrder: false,
      reason: "closed",
      opensAt: status.openAt,
      lastOrderAt: null,
    };
  }

  // storeStatus already reports closeAt on the same clock as `t`: 27 during
  // the evening, and 3 once the day has rolled over into the small hours. So
  // the two are directly comparable in both cases.
  const lastOrderAt = status.closeAt! - cutoff;

  if (t >= lastOrderAt) {
    return {
      canOrder: false,
      reason: "cutoff",
      // Opening time for the coming service day.
      opensAt: hoursFor(now.d)[0],
      lastOrderAt,
    };
  }

  return {
    canOrder: true,
    lastOrderAt,
    minutesLeft: Math.round((lastOrderAt - t) * 60),
  };
}

/** 10 -> "10 AM", 27 -> "3 AM", 12.5 -> "12:30 PM". */
export function fmtHour(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${hh % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""} ${hh < 12 ? "AM" : "PM"}`;
}

/** 2.5 -> "2h 30m", 0.5 -> "30 min". */
export function fmtDuration(decimalHours: number): string {
  const h = Math.floor(decimalHours);
  const m = Math.round((decimalHours - h) * 60);
  return h ? `${h}h ${m}m` : `${m} min`;
}

// --------------------------------------------------------------- service day

/** A calendar date in the shop's timezone, plus the weekday it falls on. */
export type NyDate = { year: number; month: number; day: number; weekday: number };

/**
 * The calendar date and wall clock in New Brunswick, regardless of server
 * locale or where the code happens to be running.
 */
export function nyParts(date: Date = new Date()): NyDate & WallClock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: STORE_TIME_ZONE,
      hour12: false,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: SHORT_DAYS.indexOf(parts.weekday ?? ""),
    d: SHORT_DAYS.indexOf(parts.weekday ?? ""),
    h: Number(parts.hour) % 24,
    m: Number(parts.minute),
    s: Number(parts.second),
  };
}

/**
 * Which trading day an instant belongs to.
 *
 * **Every number in this system that is "per day" must come from here.**
 *
 * The kitchen shuts at 3 AM, so the night of Friday the 12th runs until
 * 03:00 on Saturday the 13th. An order at 01:30 on the Saturday was taken on
 * Friday's shift, by Friday's staff, and belongs in Friday's takings. Counting
 * it as Saturday would split one night's trade across two rows on every sales
 * report and make the late-night rush — the busiest part of the night — look
 * like two quiet mornings.
 *
 * Returned as `YYYY-MM-DD`: a calendar label in the shop's own timezone, not an
 * instant. There is no such thing as "the same moment" for a trading day.
 */
export function serviceDayOf(date: Date = new Date()): string {
  const p = nyParts(date);
  const t = p.h + p.m / 60;

  // Yesterday's closing hour expressed on today's clock: a close of 27 is 3 AM.
  const yesterdayTail = hoursFor(p.weekday + 6)[1] - 24;

  if (t < yesterdayTail) {
    // Still last night's shift. Step back one calendar day, letting Date do the
    // month and year arithmetic so the 1st of March behaves.
    const prev = new Date(Date.UTC(p.year, p.month - 1, p.day));
    prev.setUTCDate(prev.getUTCDate() - 1);
    return prev.toISOString().slice(0, 10);
  }

  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/**
 * The same answer as a `Date`, for Prisma's `@db.Date` columns.
 *
 * Built at UTC midnight on purpose. A date-only column has no timezone, and
 * constructing it in local time is how a trading day ends up recorded as the
 * day before on a server running west of the shop.
 */
export function serviceDayDate(date: Date = new Date()): Date {
  return new Date(`${serviceDayOf(date)}T00:00:00.000Z`);
}

/**
 * "4:54 PM" in the shop's own timezone, wherever the server happens to be.
 *
 * Lives here rather than beside the component that first needed it: an
 * email sent from the server needs the same answer, and a server module
 * reaching into a React component file to get it is the wrong direction.
 */
export function atShopClock(date: Date): string {
  return date.toLocaleTimeString("en-US", {
    timeZone: STORE_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  });
}
