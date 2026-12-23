import "server-only";
import { prisma } from "@/lib/db";
import { nyParts } from "@/lib/hours";
import { STORES, type StoreSlug } from "@/lib/stores";
import { eachDay, percentChange, previousPeriod, type Period } from "./periods";

/**
 * Everything the dashboard counts.
 *
 * **These are orders placed on this website.** DoorDash is a different
 * channel with its own portal and its own figures, and nothing here knows
 * about it. The page says so out loud, because the two numbers sit side by
 * side in the owner's head and one of them is forty times the other.
 *
 * Counted on the order table directly rather than from a rollup. At this
 * volume a rollup would be a cache to get wrong, and thirty nights of one
 * shop is a few hundred rows — the database does not notice.
 */

/** An order that happened. Pending and expired baskets are not trade. */
const PAID_STATUSES = ["PAID", "CONFIRMED", "PREPARING", "READY", "PICKED_UP"] as const;

/** `null` means every shop — the "All stores" selection. */
export type ShopFilter = StoreSlug | null;

export type Headline = {
  /** Money taken, before refunds — the figure DoorDash calls gross sales. */
  grossCents: number;
  orders: number;
  averageCents: number;
  /** Null where the previous window had nothing to compare against. */
  grossChange: number | null;
  ordersChange: number | null;
  averageChange: number | null;
  comparedWith: string;
  previousHadTrade: boolean;
};

export type TrendPoint = {
  /** The trading night, YYYY-MM-DD. */
  day: string;
  grossCents: number;
  orders: number;
  averageCents: number;
};

export type Bucket = { label: string; grossCents: number; orders: number };

export type Extras = {
  /** Median accept-to-ready, in minutes. Null until something has been cooked. */
  kitchenMinutes: number | null;
  refundedCents: number;
  refundedOrders: number;
  cancelled: number;
  repeatCustomers: number;
  customers: number;
};

export type ShopRow = { slug: string; name: string; orders: number; grossCents: number };

export type Dish = { name: string; quantity: number; grossCents: number };

type OrderRow = {
  storeSlug: string;
  serviceDay: Date;
  createdAt: Date;
  totalCents: number;
  refundedCents: number;
  userId: string;
  confirmedAt: Date | null;
  readyAt: Date | null;
};

function dayString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** A trading night's weekday, from the date alone. UTC, so no zone can shift it. */
function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

async function ordersIn(from: string, to: string, shop: ShopFilter): Promise<OrderRow[]> {
  return prisma.order.findMany({
    where: {
      status: { in: [...PAID_STATUSES] },
      serviceDay: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) },
      ...(shop ? { storeSlug: shop } : {}),
    },
    select: {
      storeSlug: true,
      serviceDay: true,
      createdAt: true,
      totalCents: true,
      refundedCents: true,
      userId: true,
      confirmedAt: true,
      readyAt: true,
    },
  });
}

const sum = (rows: OrderRow[]) => rows.reduce((t, o) => t + o.totalCents, 0);
const mean = (rows: OrderRow[]) => (rows.length ? Math.round(sum(rows) / rows.length) : 0);

export type Analytics = {
  headline: Headline;
  trend: TrendPoint[];
  /** The same nights for the window before, for the comparison line. */
  trendPrevious: TrendPoint[];
  byWeekday: { current: Bucket[]; previous: Bucket[] };
  byHour: { current: Bucket[]; previous: Bucket[] };
  extras: Extras;
  shops: ShopRow[];
  dishes: Dish[];
  /** Loyalty points not yet spent, in cents. Only meaningful across all shops. */
  pointsOwedCents: number | null;
};

export async function loadAnalytics(
  period: Period,
  shop: ShopFilter,
  pointValueCents: number,
): Promise<Analytics> {
  const before = previousPeriod(period);

  const [current, prior, cancelled, dishRows, pointsBalance] = await Promise.all([
    ordersIn(period.from, period.to, shop),
    ordersIn(before.from, before.to, shop),
    prisma.order.count({
      where: {
        status: "CANCELLED",
        serviceDay: {
          gte: new Date(`${period.from}T00:00:00Z`),
          lte: new Date(`${period.to}T00:00:00Z`),
        },
        ...(shop ? { storeSlug: shop } : {}),
      },
    }),
    prisma.orderItem.findMany({
      where: {
        order: {
          status: { in: [...PAID_STATUSES] },
          serviceDay: {
            gte: new Date(`${period.from}T00:00:00Z`),
            lte: new Date(`${period.to}T00:00:00Z`),
          },
          ...(shop ? { storeSlug: shop } : {}),
        },
      },
      select: { nameSnapshot: true, quantity: true, lineTotalCents: true },
    }),
    // Points belong to a customer, not to a shop, so this is only ever a
    // whole-business figure. Asked for only when the whole business is on
    // screen — see pointsOwedCents below.
    shop === null
      ? prisma.user.aggregate({ _sum: { pointsBalance: true } })
      : Promise.resolve(null),
  ]);

  // ------------------------------------------------------------- headline
  const grossCents = sum(current);
  const priorGross = sum(prior);

  const headline: Headline = {
    grossCents,
    orders: current.length,
    averageCents: mean(current),
    grossChange: percentChange(grossCents, priorGross),
    ordersChange: percentChange(current.length, prior.length),
    averageChange: percentChange(mean(current), mean(prior)),
    comparedWith: before.label,
    previousHadTrade: prior.length > 0,
  };

  // ---------------------------------------------------------------- trend
  const trend = bucketByDay(current, eachDay(period.from, period.to));
  const trendPrevious = bucketByDay(prior, eachDay(before.from, before.to));

  // ------------------------------------------------------------- weekdays
  // Monday first: a trading week reads Mon→Sun, and Sunday is a working
  // night here, not the start of anything.
  const WEEK = [1, 2, 3, 4, 5, 6, 0];
  const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const byWeekday = {
    current: bucketBy(current, WEEK, NAMES, (o) => weekdayOf(dayString(o.serviceDay))),
    previous: bucketBy(prior, WEEK, NAMES, (o) => weekdayOf(dayString(o.serviceDay))),
  };

  // ---------------------------------------------------------------- hours
  /*
   * Clock time, not trading night — the whole point of this chart is "when
   * in the evening are we busy", so 1 AM must appear at 1 AM even though
   * it belongs to the previous night's takings. Read in the shop's own
   * zone, never the server's.
   */
  const HOURS = Array.from({ length: 24 }, (_, i) => i);
  const HOUR_NAMES = HOURS.map((h) =>
    h === 0 ? "12am" : h < 12 ? `${h}am` : h === 12 ? "12pm" : `${h - 12}pm`,
  );
  const byHour = {
    current: bucketBy(current, HOURS, HOUR_NAMES, (o) => nyParts(o.createdAt).h),
    previous: bucketBy(prior, HOURS, HOUR_NAMES, (o) => nyParts(o.createdAt).h),
  };

  // --------------------------------------------------------------- extras
  const cooked = current
    .filter((o) => o.confirmedAt && o.readyAt)
    .map((o) => (o.readyAt!.getTime() - o.confirmedAt!.getTime()) / 60_000)
    .sort((a, b) => a - b);

  const perCustomer = new Map<string, number>();
  for (const o of current) perCustomer.set(o.userId, (perCustomer.get(o.userId) ?? 0) + 1);

  const extras: Extras = {
    kitchenMinutes: cooked.length ? Math.round(cooked[Math.floor(cooked.length / 2)]!) : null,
    refundedCents: current.reduce((t, o) => t + o.refundedCents, 0),
    refundedOrders: current.filter((o) => o.refundedCents > 0).length,
    cancelled,
    repeatCustomers: [...perCustomer.values()].filter((n) => n > 1).length,
    customers: perCustomer.size,
  };

  // ---------------------------------------------------------------- shops
  const shops: ShopRow[] = STORES.map((s) => {
    const mine = current.filter((o) => o.storeSlug === s.slug);
    return { slug: s.slug, name: s.name, orders: mine.length, grossCents: sum(mine) };
  });

  // --------------------------------------------------------------- dishes
  const dishTotals = new Map<string, Dish>();
  for (const item of dishRows) {
    const row = dishTotals.get(item.nameSnapshot) ?? {
      name: item.nameSnapshot,
      quantity: 0,
      grossCents: 0,
    };
    row.quantity += item.quantity;
    row.grossCents += item.lineTotalCents;
    dishTotals.set(item.nameSnapshot, row);
  }
  const dishes = [...dishTotals.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 10);

  return {
    headline,
    trend,
    trendPrevious,
    byWeekday,
    byHour,
    extras,
    shops,
    dishes,
    pointsOwedCents:
      pointsBalance === null ? null : (pointsBalance._sum.pointsBalance ?? 0) * pointValueCents,
  };
}

/** Every night in the window gets a point, so a quiet night is a zero. */
function bucketByDay(rows: OrderRow[], days: string[]): TrendPoint[] {
  const totals = new Map<string, OrderRow[]>();
  for (const o of rows) {
    const key = dayString(o.serviceDay);
    (totals.get(key) ?? totals.set(key, []).get(key)!).push(o);
  }
  return days.map((day) => {
    const mine = totals.get(day) ?? [];
    return {
      day,
      grossCents: sum(mine),
      orders: mine.length,
      averageCents: mean(mine),
    };
  });
}

/** Every slot present, in a fixed order, whether or not anything landed in it. */
function bucketBy(
  rows: OrderRow[],
  slots: number[],
  names: string[],
  slotOf: (o: OrderRow) => number,
): Bucket[] {
  const totals = new Map<number, OrderRow[]>();
  for (const o of rows) {
    const key = slotOf(o);
    (totals.get(key) ?? totals.set(key, []).get(key)!).push(o);
  }
  return slots.map((slot) => {
    const mine = totals.get(slot) ?? [];
    return { label: names[slot]!, grossCents: sum(mine), orders: mine.length };
  });
}
