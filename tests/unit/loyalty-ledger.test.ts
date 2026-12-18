import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { reverseOrderPoints, settleOrderPoints } from "@/lib/loyalty/ledger";

/**
 * The ledger against a real database.
 *
 * The pure rules are covered in loyalty-rules.test.ts. What is checked HERE is
 * everything those cannot see: that the cached balance and the ledger move in
 * the same transaction, that a refund writes both of its movements, and that
 * pressing refund twice does not pay the restore twice.
 *
 * Creates its own throwaway rows and removes them afterwards, so it can run
 * against a working database without touching anything else in it. Skipped
 * entirely when DATABASE_URL does not point somewhere local, so it can never
 * run against production.
 */

const url = process.env.DATABASE_URL ?? "";
const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const prisma = new PrismaClient();

const suite = isLocal ? describe : describe.skip;
const tag = `ledger-test-${Date.now()}`;
let userId = "";
const storeSlug = "new-brunswick";

async function makeOrder(opts: {
  number: string;
  subtotalCents: number;
  discountCents: number;
  pointsSpent: number;
}) {
  const order = await prisma.order.create({
    data: {
      orderNumber: opts.number,
      userId,
      storeSlug,
      serviceDay: new Date("2026-12-12T00:00:00.000Z"),
      status: "PAID",
      subtotalCents: opts.subtotalCents,
      discountCents: opts.discountCents,
      taxCents: 0,
      totalCents: opts.subtotalCents - opts.discountCents,
      pointsSpent: opts.pointsSpent,
      customerNameSnapshot: "Ledger Test",
      customerPhoneSnapshot: "+17325550000",
    },
    select: { id: true, userId: true, subtotalCents: true, discountCents: true, pointsSpent: true },
  });
  return order;
}

const balanceOf = async () =>
  (await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { pointsBalance: true } }))
    .pointsBalance;

beforeAll(async () => {
  if (!isLocal) return;
  const user = await prisma.user.create({
    data: {
      email: `${tag}@example.test`,
      name: "Ledger Test",
      phone: `+1999${String(Date.now()).slice(-7)}`,
      role: "CUSTOMER",
      pointsBalance: 0,
    },
    select: { id: true },
  });
  userId = user.id;
});

afterAll(async () => {
  if (isLocal && userId) {
    // LoyaltyEvent cascades from the user; orders have to go first because they
    // are deliberately not cascaded from it.
    await prisma.loyaltyEvent.deleteMany({ where: { userId } });
    await prisma.orderItem.deleteMany({ where: { order: { userId } } });
    await prisma.order.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
  }
  await prisma.$disconnect();
});

suite("the points ledger", () => {
  it("earns on the discounted subtotal and keeps the cache in step", async () => {
    const order = await makeOrder({
      number: `${tag}-a`,
      subtotalCents: 3000,
      discountCents: 0,
      pointsSpent: 0,
    });

    const result = await prisma.$transaction((tx) => settleOrderPoints(tx, order));

    expect(result.pointsEarned).toBe(30);
    expect(await balanceOf()).toBe(30);

    const sum = await prisma.loyaltyEvent.aggregate({
      where: { userId },
      _sum: { points: true },
    });
    expect(sum._sum.points).toBe(30);
  });

  it("spends and earns on the same order, in that order", async () => {
    // Balance is 30 from the test above. Top it up to 200 the way the owner
    // would: an adjustment is not needed, another order will do.
    const filler = await makeOrder({
      number: `${tag}-b`,
      subtotalCents: 17_000,
      discountCents: 0,
      pointsSpent: 0,
    });
    await prisma.$transaction((tx) => settleOrderPoints(tx, filler));
    expect(await balanceOf()).toBe(200);

    // Now the owner's own case: a $60 basket with a $20 reward on it.
    const order = await makeOrder({
      number: `${tag}-c`,
      subtotalCents: 6000,
      discountCents: 2000,
      pointsSpent: 200,
    });
    const result = await prisma.$transaction((tx) => settleOrderPoints(tx, order));

    // Earned on $40, not $60.
    expect(result.pointsEarned).toBe(40);
    expect(await balanceOf()).toBe(40);

    const kinds = await prisma.loyaltyEvent.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: "asc" },
      select: { kind: true, points: true },
    });
    expect(kinds).toEqual([
      { kind: "SPEND", points: -200 },
      { kind: "EARN", points: 40 },
    ]);
  });

  it("a refund writes BOTH movements and lands back at 200", async () => {
    // This is the case that goes wrong if only the clawback is implemented:
    // the customer would be left at 0 having paid 200 points for nothing.
    const order = await prisma.order.findFirstOrThrow({
      where: { orderNumber: `${tag}-c` },
      select: { id: true },
    });

    const result = await prisma.$transaction((tx) =>
      reverseOrderPoints(tx, order.id, "Out of stock"),
    );

    expect(result).toMatchObject({ clawback: 40, restore: 200 });
    expect(await balanceOf()).toBe(200);
  });

  it("is idempotent, so a double-tapped refund cannot pay twice", async () => {
    const order = await prisma.order.findFirstOrThrow({
      where: { orderNumber: `${tag}-c` },
      select: { id: true },
    });

    const again = await prisma.$transaction((tx) =>
      reverseOrderPoints(tx, order.id, "Double tap"),
    );

    expect(again).toBeNull();
    expect(await balanceOf()).toBe(200);
  });

  it("leaves the cache exactly equal to the ledger", async () => {
    const sum = await prisma.loyaltyEvent.aggregate({
      where: { userId },
      _sum: { points: true },
    });
    expect(sum._sum.points).toBe(await balanceOf());
  });

  it("restores spent points even when no money was taken", async () => {
    // A $0 order, paid for entirely with points. Nothing to refund to a card,
    // but the points must come back.
    const order = await makeOrder({
      number: `${tag}-d`,
      subtotalCents: 1300,
      discountCents: 1300,
      pointsSpent: 130,
    });
    await prisma.$transaction((tx) => settleOrderPoints(tx, order));
    const afterSettle = await balanceOf();
    expect(afterSettle).toBe(70); // 200 − 130, and nothing earned on $0

    const result = await prisma.$transaction((tx) =>
      reverseOrderPoints(tx, order.id, "Out of stock"),
    );
    expect(result).toMatchObject({ clawback: 0, restore: 130 });
    expect(await balanceOf()).toBe(200);
  });
});
