import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../src/lib/auth/password";

/**
 * The poll behind both queue screens.
 *
 * This endpoint is the most-called thing in the system — a tablet asks it
 * six times a minute all night and a manager's tab four — so it has two
 * one-statement fast paths rather than resolving a session and a queue
 * separately. That is a performance decision sitting directly on top of a
 * permission decision, which is exactly the combination worth testing
 * through real HTTP rather than trusting by reading.
 *
 * What these prove is the thing a unit test cannot: that the fast paths
 * reach the SAME answer the slow path would, and refuse everybody the slow
 * path would refuse. The privilege rules themselves are enumerated far more
 * cheaply in tests/unit/kitchen-policy.test.ts; this is about whether the
 * shortcut around them is honest.
 */

const prisma = new PrismaClient();

test.describe.configure({ mode: "serial" });

const PASSWORD = "a good enough password";

/** Separate identities and shops per project, so the two never collide. */
const WHO = {
  desktop: {
    owner: { email: "pulse-owner-201@example.test", phone: "+12015550801" },
    customer: { email: "pulse-cust-201@example.test", phone: "+12015550802" },
    shop: "sayreville",
    shopName: "Sayreville",
    other: "paterson",
  },
  mobile: {
    owner: { email: "pulse-owner-973@example.test", phone: "+19735550801" },
    customer: { email: "pulse-cust-973@example.test", phone: "+19735550802" },
    shop: "paterson",
    shopName: "Paterson",
    other: "sayreville",
  },
} as const;

function who() {
  return WHO[test.info().project.name as keyof typeof WHO] ?? WHO.desktop;
}

async function wipe() {
  const w = who();
  const rows = await prisma.user.findMany({
    where: {
      OR: [
        { email: { in: [w.owner.email, w.customer.email] } },
        { phone: { in: [w.owner.phone, w.customer.phone] } },
      ],
    },
    select: { id: true },
  });
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.kitchenSession.deleteMany({ where: { storeSlug: w.shop } });
  await prisma.loginAttempt.deleteMany({ where: { identifier: `kitchen-pin:${w.shop}` } });
}

async function makeUser(role: "OWNER" | "CUSTOMER") {
  const w = who();
  const it = role === "OWNER" ? w.owner : w.customer;
  await prisma.user.create({
    data: {
      name: role === "OWNER" ? "Shahzad" : "A customer",
      email: it.email,
      phone: it.phone,
      passwordHash: await hashPassword(PASSWORD),
      emailVerifiedAt: new Date(),
      role,
    },
  });
  return it;
}

async function signIn(page: Page, email: string) {
  await page.goto("/login?password=1");
  await page.getByLabel("Email or mobile number").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL(/\/(admin|account)$/);
}

/** What the slow path would have answered, computed independently here. */
async function expectedVersion(storeSlug: string) {
  const all = await prisma.order.aggregate({
    where: { storeSlug, status: { in: ["PAID", "CONFIRMED", "PREPARING", "READY"] } },
    _count: { _all: true },
    _max: { updatedAt: true },
  });
  return `${all._count._all}:${all._max.updatedAt?.getTime() ?? 0}`;
}

test.beforeEach(wipe);

test.afterAll(async () => {
  await wipe();
  await prisma.$disconnect();
});

test("a signed-in owner is answered, with the version the queue really has", async ({ page }) => {
  const w = who();
  const owner = await makeUser("OWNER");
  await signIn(page, owner.email);

  const response = await page.request.get(`/api/kitchen/pulse?shop=${w.shop}`);
  expect(response.status()).toBe(200);

  const body = (await response.json()) as { v: string };
  // The whole correctness argument for the fast path in one assertion: the
  // shortcut and the aggregate it replaced must say the same thing. If these
  // ever drifted, a manager would see phantom refreshes — or, far worse,
  // stop seeing real ones.
  expect(body.v).toBe(await expectedVersion(w.shop));
});

test("a manager may ask after another shop", async ({ page }) => {
  const w = who();
  const owner = await makeUser("OWNER");
  await signIn(page, owner.email);

  // For a back-office role, choosing a shop is navigation and not a
  // permission decision — see decideKitchenAccess.
  const response = await page.request.get(`/api/kitchen/pulse?shop=${w.other}`);
  expect(response.status()).toBe(200);
  expect(((await response.json()) as { v: string }).v).toBe(await expectedVersion(w.other));
});

test("a customer is told nothing", async ({ page }) => {
  const w = who();
  const customer = await makeUser("CUSTOMER");
  await signIn(page, customer.email);

  // 204, not 403: the screens read it as "stop polling", and it tells
  // somebody probing nothing about which shops exist.
  const response = await page.request.get(`/api/kitchen/pulse?shop=${w.shop}`);
  expect(response.status()).toBe(204);
});

test("signed out is told nothing", async ({ page }) => {
  const w = who();
  const response = await page.request.get(`/api/kitchen/pulse?shop=${w.shop}`);
  expect(response.status()).toBe(204);
});

test("a disabled account stops being answered at once", async ({ page }) => {
  const w = who();
  const owner = await makeUser("OWNER");
  await signIn(page, owner.email);
  await expect(await page.request.get(`/api/kitchen/pulse?shop=${w.shop}`)).toBeTruthy();

  // The break-glass in validateSessionToken. A fast path that skipped it
  // would be a fast path that outlived a revoked login — the one thing
  // this column exists to prevent.
  await prisma.user.update({ where: { email: owner.email }, data: { disabledAt: new Date() } });

  const after = await page.request.get(`/api/kitchen/pulse?shop=${w.shop}`);
  expect(after.status()).toBe(204);
});

test("an expired session stops being answered", async ({ page }) => {
  const w = who();
  const owner = await makeUser("OWNER");
  await signIn(page, owner.email);

  /*
   * Pushed an hour into the past, which is the case that caught a real bug:
   * `expiresAt` is a naive column and `now()` is not, so comparing them
   * directly made Postgres read every stored expiry in the SERVER's
   * timezone — five hours of grace on a machine set to New York. An hour
   * is inside that window and would have passed.
   */
  await prisma.session.updateMany({
    where: { user: { email: owner.email } },
    data: { expiresAt: new Date(Date.now() - 60 * 60 * 1000) },
  });

  const response = await page.request.get(`/api/kitchen/pulse?shop=${w.shop}`);
  expect(response.status()).toBe(204);
});

/*
 * The PIN side of the same endpoint is NOT retested here.
 *
 * "the tablet's pulse answers its own shop, and nobody else's" in
 * people.spec.ts already drives a real keypad and proves exactly the case
 * this change could have broken: a tablet pinned to one shop asking after
 * another's queue is refused. It belongs there, next to the keypad helper
 * that knows how to tap six digits without dropping one — the manager
 * fast path added here is gated on there being no kitchen cookie precisely
 * so that test's answer cannot change.
 */
