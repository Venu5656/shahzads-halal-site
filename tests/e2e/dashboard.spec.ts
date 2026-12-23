import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../src/lib/auth/password";
import { serviceDayOf } from "../../src/lib/hours";
import { formatCents } from "../../src/lib/money";

/**
 * The manager's two screens: the numbers, and the orders behind them.
 *
 * Built against orders this file creates itself, at known amounts on
 * known nights, so every figure on the page has an arithmetic answer. A
 * dashboard tested against whatever happens to be in the database can
 * only be checked for "renders without crashing", which is the half that
 * was never going to be wrong.
 */

const prisma = new PrismaClient();
test.describe.configure({ mode: "serial" });

const PASSWORD = "a good enough password";

/** Separate shops and identities per project so desktop and mobile never collide. */
const WHO = {
  desktop: {
    owner: { email: "dash-owner-201@example.test", phone: "+12015550801" },
    customer: { email: "dash-cust-201@example.test", phone: "+12015550802" },
    shop: "sayreville",
    shopName: "Sayreville",
    prefix: "DSH",
  },
  mobile: {
    owner: { email: "dash-owner-973@example.test", phone: "+19735550801" },
    customer: { email: "dash-cust-973@example.test", phone: "+19735550802" },
    shop: "paterson",
    shopName: "Paterson",
    prefix: "DSM",
  },
} as const;

function who() {
  return WHO[test.info().project.name as keyof typeof WHO] ?? WHO.desktop;
}

/** A night nothing else in the suite uses, with an empty one before it. */
const LONELY_NIGHT = "2026-02-14";

function dayBefore(day: string, by: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - by);
  return at.toISOString().slice(0, 10);
}

async function wipe() {
  const w = who();
  const users = await prisma.user.findMany({
    where: { email: { in: [w.owner.email, w.customer.email] } },
    select: { id: true },
  });
  const ids = users.map((u) => u.id);
  if (ids.length) {
    await prisma.printJob.deleteMany({ where: { order: { userId: { in: ids } } } });
    await prisma.loyaltyEvent.deleteMany({ where: { userId: { in: ids } } });
    await prisma.orderItem.deleteMany({ where: { order: { userId: { in: ids } } } });
    await prisma.order.deleteMany({ where: { userId: { in: ids } } });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
}

/**
 * Two nights of known trade, and one order on a night before that.
 *
 * Tonight: two orders totalling $30.00. Last night: one at $10.00. And
 * one eight nights back, which is outside "last 7 days" and inside "last
 * 30" — the row that proves the filter is doing something.
 */
async function seed() {
  const w = who();
  const today = serviceDayOf();

  const owner = await prisma.user.create({
    data: {
      name: "Dash Owner",
      email: w.owner.email,
      phone: w.owner.phone,
      role: "OWNER",
      passwordHash: await hashPassword(PASSWORD),
      emailVerifiedAt: new Date(),
    },
  });
  const customer = await prisma.user.create({
    data: {
      name: "Nadia Khan",
      email: w.customer.email,
      phone: w.customer.phone,
      role: "CUSTOMER",
      emailVerifiedAt: new Date(),
    },
  });

  const make = async (n: string, day: string, cents: number, dish: string) =>
    prisma.order.create({
      data: {
        orderNumber: `${w.prefix}-${n}`,
        userId: customer.id,
        storeSlug: w.shop,
        status: "PICKED_UP",
        serviceDay: new Date(`${day}T00:00:00Z`),
        subtotalCents: cents,
        taxCents: 0,
        totalCents: cents,
        customerNameSnapshot: "Nadia Khan",
        customerPhoneSnapshot: w.customer.phone,
        items: { create: { nameSnapshot: dish, quantity: 1, unitPriceCents: cents, lineTotalCents: cents } },
      },
    });

  await make("001", today, 2000, "Chicken over Rice");
  await make("002", today, 1000, "Lamb Gyro");
  await make("003", dayBefore(today, 1), 1000, "Falafel over Rice");
  await make("004", dayBefore(today, 8), 9900, "Shrimp Platter");

  /*
   * One order on a night far enough back that nothing else in the suite
   * trades there, with the night before it empty. That is the only way
   * to test "no history to compare against" honestly: the recent nights
   * all have other specs' orders in them, so the comparison is real and
   * a percentage genuinely should appear.
   */
  await make("005", LONELY_NIGHT, 5500, "Chapli Kabab Mix");

  return { owner, customer, today };
}

/**
 * What the page ought to say, worked out independently.
 *
 * The database is shared with every other spec in the suite, so this
 * shop has trade in it that this file did not create and must not
 * assume away. Hard-coding "$139.00" tests nothing except that nobody
 * else used Sayreville — and somebody does.
 *
 * So the expectation is computed here with a plain aggregate, against
 * the same two dates the page was given. Different code reaching the
 * same answer is a real check; the page agreeing with a number this
 * file also invented would not be.
 */
const PAID = ["PAID", "CONFIRMED", "PREPARING", "READY", "PICKED_UP"] as const;

async function expected(shop: string, from: string, to: string) {
  const agg = await prisma.order.aggregate({
    where: {
      storeSlug: shop,
      status: { in: [...PAID] },
      serviceDay: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) },
    },
    _sum: { totalCents: true },
    _count: { _all: true },
  });
  const gross = agg._sum.totalCents ?? 0;
  const orders = agg._count._all;
  return {
    gross: formatCents(gross),
    orders: String(orders),
    average: formatCents(orders ? Math.round(gross / orders) : 0),
  };
}

async function signInAsOwner(page: Page) {
  await page.goto("/login?password=1");
  await page.getByLabel("Email or mobile number").fill(who().owner.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test.beforeAll(async () => {
  await wipe();
  await seed();
});

test.afterAll(async () => {
  await wipe();
  await prisma.$disconnect();
});

test("the headline figures are the arithmetic, for the shop and window chosen", async ({ page }) => {
  const w = who();
  await signInAsOwner(page);
  await page.goto(`/admin/dashboard?shop=${w.shop}&period=today`);

  const gross = page.locator('[data-stat="Gross sales"]');
  const average = page.locator('[data-stat="Average order"]');
  const orders = page.locator('[data-stat="Total orders"]');
  const today = serviceDayOf();

  for (const [key, from] of [
    ["today", today],
    ["last7", dayBefore(today, 6)],
    ["last30", dayBefore(today, 29)],
  ] as const) {
    await page.goto(`/admin/dashboard?shop=${w.shop}&period=${key}`);
    const want = await expected(w.shop, from, today);
    await expect(gross, `gross over ${key}`).toContainText(want.gross);
    await expect(orders, `orders over ${key}`).toContainText(want.orders);
    await expect(average, `average over ${key}`).toContainText(want.average);
  }

  /*
   * And the filter genuinely bites: the order eight nights back is
   * outside seven nights and inside thirty. Checked by order number, so
   * no other spec's data can make it pass by accident.
   */
  await page.goto(`/admin/dashboard/history?shop=${w.shop}&period=last7`);
  await expect(page.getByText(`${w.prefix}-004`)).toHaveCount(0);
  await page.goto(`/admin/dashboard/history?shop=${w.shop}&period=last30`);
  await expect(page.getByText(`${w.prefix}-004`)).toBeVisible();
});

/*
 * The case every new shop is in, and the one a dashboard most often
 * lies about. Nothing traded in the window before, so there is no
 * percentage to print — and "+100%" or "+∞%" would both be false.
 */
test("says nothing rather than inventing a percentage with no history", async ({ page }) => {
  await signInAsOwner(page);
  await page.goto(
    `/admin/dashboard?shop=${who().shop}&period=custom&from=${LONELY_NIGHT}&to=${LONELY_NIGHT}`,
  );

  // There was trade that night...
  await expect(page.locator('[data-stat="Gross sales"]')).toContainText("$55.00");
  // ...and nothing at all the night before, so there is no percentage to
  // print and the page says so instead of inventing one.
  await expect(
    page.locator('[data-stat="Gross sales"]').getByText(/Nothing in the night before to compare/),
  ).toBeVisible();
  await expect(page.getByText("∞")).toHaveCount(0);
  await expect(page.getByText("+100.0%")).toHaveCount(0);
});

test("one shop's figures are that shop's alone", async ({ page }) => {
  const w = who();
  await signInAsOwner(page);

  // The other shops have their own trade; this one's total must not move
  // when all stores are shown, it must grow.
  await page.goto(`/admin/dashboard?shop=${w.shop}&period=today`);
  const mine = await expected(w.shop, serviceDayOf(), serviceDayOf());
  await expect(page.locator('[data-stat="Gross sales"]')).toContainText(mine.gross);
  // By shop only belongs on the combined view.
  await expect(page.getByRole("heading", { name: "By shop" })).toHaveCount(0);

  await page.goto("/admin/dashboard?period=today");
  await expect(page.getByRole("heading", { name: "By shop" })).toBeVisible();
  // The row in that list, not the hidden <option> of the same name in
  // the shop picker.
  await expect(page.getByRole("link", { name: w.shopName, exact: true })).toBeVisible();
});

test("the history link arrives already filtered the same way", async ({ page }) => {
  const w = who();
  await signInAsOwner(page);
  await page.goto(`/admin/dashboard?shop=${w.shop}&period=last7`);

  await page.getByRole("link", { name: /See order history/ }).click();
  await expect(page).toHaveURL(new RegExp(`shop=${w.shop}`));
  await expect(page).toHaveURL(/period=last7/);
  // The three this file put inside seven nights are all there.
  for (const n of ["001", "002", "003"]) {
    await expect(page.getByText(`${w.prefix}-${n}`)).toBeVisible();
  }
});

test("history finds one order by number, by name, and by nothing at all", async ({ page }) => {
  const w = who();
  await signInAsOwner(page);
  await page.goto(`/admin/dashboard/history?shop=${w.shop}&period=last30`);

  await page.getByPlaceholder("Order number, name, phone…").fill(`${w.prefix}-004`);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText(/^1 order ·/)).toBeVisible();
  await expect(page.getByText("$99.00")).toBeVisible();

  await page.getByPlaceholder("Order number, name, phone…").fill("Nadia Khan");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText(/^4 orders ·/)).toBeVisible();

  await page.getByPlaceholder("Order number, name, phone…").fill("nobody at all");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText(/Nothing matches/)).toBeVisible();
});

test("an order opens into what was ordered and what was charged", async ({ page }) => {
  const w = who();
  await signInAsOwner(page);
  await page.goto(`/admin/dashboard/history/${w.prefix}-001`);

  await expect(page.getByRole("heading", { name: `${w.prefix}-001` })).toBeVisible();
  await expect(page.getByText("Chicken over Rice")).toBeVisible();
  await expect(page.getByText("$20.00").first()).toBeVisible();
  await expect(page.getByText("Nadia Khan")).toBeVisible();
  // The timeline, not just the status word.
  await expect(page.getByText("Placed")).toBeVisible();
});

test("the CSV holds the same orders as the screen", async ({ page }) => {
  const w = who();
  await signInAsOwner(page);

  const csv = await page.evaluate(async (shop) => {
    const res = await fetch(`/admin/dashboard/history/export?shop=${shop}&period=last30`);
    return { status: res.status, type: res.headers.get("content-type"), body: await res.text() };
  }, w.shop);

  expect(csv.status).toBe(200);
  expect(csv.type).toContain("text/csv");

  const rows = csv.body.replace(/^﻿/, "").trim().split("\r\n");
  expect(rows[0]).toContain("Order,Shop,Trading night");
  // Exactly the orders the screen is showing, plus the header — not a
  // page of fifty, and not this file's four either, because the shop has
  // other specs' trade in it.
  const onScreen = await expected(w.shop, dayBefore(serviceDayOf(), 29), serviceDayOf());
  expect(rows).toHaveLength(Number(onScreen.orders) + 1);
  expect(csv.body).toContain(`${w.prefix}-001`);
  // Money as dollars, because this is opened in a spreadsheet and summed.
  expect(csv.body).toContain("20.00");
});

/*
 * The takings of three shops, the customers' phone numbers and every
 * order ever placed. A signed-in customer must get nowhere near it.
 */
test("a customer cannot reach the takings or the history", async ({ page }) => {
  const w = who();
  const password = "customer-good-password";
  await prisma.user.update({
    where: { email: w.customer.email },
    data: { passwordHash: await hashPassword(password) },
  });

  await page.goto("/login?password=1");
  await page.getByLabel("Email or mobile number").fill(w.customer.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();

  // Wait for the submit to land before going anywhere, or the next
  // navigation races it and the test measures a signed-out visitor.
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15_000 });
  await expect(page).not.toHaveURL(/\/admin/);
  // /account redirects a signed-out visitor to the login page, so landing
  // on it is the proof that this really is a signed-in customer.
  await page.goto("/account");
  await expect(page).toHaveURL(/\/account/);

  /*
   * The property that matters is not the status code — a redirect to the
   * login page is a 200 once the browser has followed it — but whether
   * any of the contents came back. Three shops' takings, every
   * customer's phone number, and every order ever placed.
   */
  for (const [path, marker] of [
    ["/admin/dashboard", "Takings."],
    ["/admin/dashboard/history", "Order history."],
    [`/admin/dashboard/history/${w.prefix}-001`, "What they ordered"],
    ["/admin/dashboard/history/export", "Trading night"],
  ] as const) {
    await page.goto(path);
    const body = await page.content();
    expect(body.includes(marker), `${path} must not show its contents to a customer`).toBe(false);
    expect(body).not.toContain(w.customer.phone);
  }
});
