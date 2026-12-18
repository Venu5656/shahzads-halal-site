import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../src/lib/auth/password";

/**
 * Making the logins the shop runs on.
 *
 * This screen exists because there was no way at all to create a manager or a
 * shop login in production: the seed makes one owner from environment
 * variables and the dev script makes fake ones. So the thing worth proving
 * end to end is not that a form submits — it is that a login created through
 * the back office **actually signs in and lands on the kitchen screen**, and
 * that switching it off takes effect on the tablet already open on the
 * counter rather than at some future sign-in.
 *
 * The privilege matrix itself is checked exhaustively and cheaply in
 * tests/unit/people-policy.test.ts. What is checked here is the half that
 * unit tests cannot see: the session, the redirect, and the refusal of a
 * form that has been edited in the browser.
 */

const prisma = new PrismaClient();

test.describe.configure({ mode: "serial" });

const OWNER_PASSWORD = "a good enough password";
const SHOP_PASSWORD = "counter tablet password";
const NEW_PASSWORD = "the replacement password";

/** Separate identities per project, so desktop and mobile never collide. */
const WHO = {
  desktop: {
    owner: { email: "people-owner-201@example.test", phone: "+12015550701" },
    manager: { email: "people-mgr-201@example.test", phone: "+12015550702" },
    shop: { email: "people-shop-201@example.test", phone: "+12015550703" },
  },
  mobile: {
    owner: { email: "people-owner-973@example.test", phone: "+19735550701" },
    manager: { email: "people-mgr-973@example.test", phone: "+19735550702" },
    shop: { email: "people-shop-973@example.test", phone: "+19735550703" },
  },
} as const;

function who() {
  return WHO[test.info().project.name as keyof typeof WHO] ?? WHO.desktop;
}

async function wipe() {
  const w = who();
  const emails = [w.owner.email, w.manager.email, w.shop.email];
  const phones = [w.owner.phone, w.manager.phone, w.shop.phone];
  const rows = await prisma.user.findMany({
    where: { OR: [{ email: { in: emails } }, { phone: { in: phones } }] },
    select: { id: true },
  });
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
}

async function makeOwner() {
  const { owner } = who();
  await prisma.user.create({
    data: {
      name: "Shahzad",
      email: owner.email,
      phone: owner.phone,
      passwordHash: await hashPassword(OWNER_PASSWORD),
      emailVerifiedAt: new Date(),
      role: "OWNER",
    },
  });
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login?password=1");
  await page.getByLabel("Email or mobile number").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
}

async function signInAsOwner(page: Page) {
  await signIn(page, who().owner.email, OWNER_PASSWORD);
  await expect(page).toHaveURL(/\/admin$/);
}

test.beforeEach(async () => {
  await wipe();
  await makeOwner();
});

test.afterAll(async () => {
  await wipe();
  await prisma.$disconnect();
});

test("a shop login made in the back office can sign in and reach its own kitchen screen", async ({
  page,
  browser,
}) => {
  const { shop } = who();
  await signInAsOwner(page);

  await page.goto("/admin/people");
  await expect(page.getByRole("heading", { name: "Logins", exact: true })).toBeVisible();

  /*
   * The warning that matters: no shop login means no way to see an order.
   *
   * Asserted against the real count rather than assumed, because a developer
   * database has the fixture logins from scripts/dev-data.ts in it and a
   * fresh production one does not. The banner is the first thing the owner
   * sees on the night he opens, so it is worth checking where it applies
   * rather than skipping it everywhere.
   */
  const alreadyHaveOne = await prisma.user.count({ where: { role: "STAFF", disabledAt: null } });
  if (alreadyHaveOne === 0) {
    await expect(page.getByText("No shop login exists yet")).toBeVisible();
  }

  // STAFF is the default, so there is nothing to choose yet — the shop is.
  await page.getByLabel("Which shop").selectOption("new-brunswick");
  await page.getByLabel("Name", { exact: true }).fill("New Brunswick counter");
  await page.getByLabel("Email", { exact: true }).fill(shop.email);
  await page.getByLabel("Phone", { exact: true }).fill(shop.phone);
  await page.getByLabel("Password", { exact: true }).fill(SHOP_PASSWORD);
  await page.getByRole("button", { name: /create the shop login/i }).click();

  await expect(page.getByText(/can sign in at \/login/i)).toBeVisible();
  await expect(page.getByText("No shop login exists yet")).toHaveCount(0);

  // The row is listed, pinned to its shop.
  const row = page.locator("li").filter({ hasText: "New Brunswick counter" }).first();
  await expect(row).toBeVisible();
  await expect(row.getByText("New Brunswick", { exact: true })).toBeVisible();
  await expect(row.getByText("Has never signed in")).toBeVisible();

  /*
   * The point of the whole screen. A fresh browser, the password that was
   * just typed into the back office, and the kitchen screen at the end of it
   * — which is what nobody could do before this existed.
   */
  const context = await browser.newContext();
  const tablet = await context.newPage();
  await signIn(tablet, shop.email, SHOP_PASSWORD);
  await expect(tablet).toHaveURL(/\/kitchen/);
  await expect(tablet.getByText(/New Brunswick/i).first()).toBeVisible();

  // And it is a shop login, not a back office one: the manager area is a 404.
  const res = await tablet.goto("/admin");
  expect(res?.status()).toBe(404);

  await context.close();
});

test("the owner can make a manager, who lands in the back office", async ({ page, browser }) => {
  const { manager } = who();
  await signInAsOwner(page);
  await page.goto("/admin/people");

  // The owner, unlike a manager, is offered the choice.
  await page.getByText("A manager", { exact: true }).click();
  // Choosing a manager takes the shop picker away — only a shop login has one.
  await expect(page.getByLabel("Which shop")).toHaveCount(0);

  await page.getByLabel("Name", { exact: true }).fill("Manager A");
  await page.getByLabel("Email", { exact: true }).fill(manager.email);
  await page.getByLabel("Phone", { exact: true }).fill(manager.phone);
  await page.getByLabel("Password", { exact: true }).fill(SHOP_PASSWORD);
  await page.getByRole("button", { name: /create the manager/i }).click();

  await expect(page.getByText(/open the manager area/i)).toBeVisible();

  const context = await browser.newContext();
  const theirs = await context.newPage();
  await signIn(theirs, manager.email, SHOP_PASSWORD);
  await expect(theirs).toHaveURL(/\/admin$/);
  // A manager with no shop is not pinned to one — no storeSlug was written.
  const row = await prisma.user.findUniqueOrThrow({ where: { email: manager.email } });
  expect(row.storeSlug).toBeNull();
  expect(row.role).toBe("MANAGER");

  await context.close();
});

test("switching a login off signs out the tablet already open on the counter", async ({
  page,
  browser,
}) => {
  const { shop } = who();
  await signInAsOwner(page);

  // Made directly: this test is about switching off, not about the form.
  await prisma.user.create({
    data: {
      name: "Counter tablet",
      email: shop.email,
      phone: shop.phone,
      passwordHash: await hashPassword(SHOP_PASSWORD),
      emailVerifiedAt: new Date(),
      role: "STAFF",
      storeSlug: "new-brunswick",
    },
  });

  const context = await browser.newContext();
  const tablet = await context.newPage();
  await signIn(tablet, shop.email, SHOP_PASSWORD);
  await expect(tablet).toHaveURL(/\/kitchen/);

  // The owner switches it off while the tablet is sitting there signed in.
  await page.goto("/admin/people");
  const row = page.locator("li").filter({ hasText: "Counter tablet" }).first();
  await row.getByRole("button", { name: "Switch off" }).click();
  await row.getByRole("button", { name: /yes, switch it off/i }).click();
  await expect(page.getByText(/switched off and signed out everywhere/i)).toBeVisible();

  /*
   * The tablet's next request, not its next sign-in. A shared login whose
   * password has walked out of the building has to stop working now, and the
   * session on the counter is the one nobody thinks to close.
   */
  await tablet.goto("/kitchen");
  await expect(tablet).toHaveURL(/\/login/);

  // And it cannot get back in with the password it still has.
  await signIn(tablet, shop.email, SHOP_PASSWORD);
  await expect(tablet.getByText(/don't match/i)).toBeVisible();

  // Back on again, and it works again.
  await page.goto("/admin/people");
  const offRow = page.locator("li").filter({ hasText: "Counter tablet" }).first();
  await offRow.getByRole("button", { name: /switch back on/i }).click();
  await expect(page.getByText(/can sign in again/i)).toBeVisible();

  await signIn(tablet, shop.email, SHOP_PASSWORD);
  await expect(tablet).toHaveURL(/\/kitchen/);

  await context.close();
});

test("a new password replaces the old one and signs every device out", async ({
  page,
  browser,
}) => {
  const { shop } = who();
  await signInAsOwner(page);

  await prisma.user.create({
    data: {
      name: "Counter tablet",
      email: shop.email,
      phone: shop.phone,
      passwordHash: await hashPassword(SHOP_PASSWORD),
      emailVerifiedAt: new Date(),
      role: "STAFF",
      storeSlug: "new-brunswick",
    },
  });

  const context = await browser.newContext();
  const tablet = await context.newPage();
  await signIn(tablet, shop.email, SHOP_PASSWORD);
  await expect(tablet).toHaveURL(/\/kitchen/);

  await page.goto("/admin/people");
  const row = page.locator("li").filter({ hasText: "Counter tablet" }).first();
  await row.getByRole("button", { name: "New password" }).click();
  await row.getByLabel("New password").fill(NEW_PASSWORD);
  await row.getByRole("button", { name: "Change it" }).click();
  await expect(page.getByText(/every device on it is signed out/i)).toBeVisible();

  // Signed out where it was already open.
  await tablet.goto("/kitchen");
  await expect(tablet).toHaveURL(/\/login/);

  // The old password is dead; the new one works.
  await signIn(tablet, shop.email, SHOP_PASSWORD);
  await expect(tablet.getByText(/don't match/i)).toBeVisible();

  await signIn(tablet, shop.email, NEW_PASSWORD);
  await expect(tablet).toHaveURL(/\/kitchen/);

  await context.close();
});

test("a manager cannot make a manager, even by editing the form", async ({ page }) => {
  const { manager, shop } = who();
  await prisma.user.create({
    data: {
      name: "Manager A",
      email: manager.email,
      phone: manager.phone,
      passwordHash: await hashPassword(OWNER_PASSWORD),
      emailVerifiedAt: new Date(),
      role: "MANAGER",
    },
  });

  await signIn(page, manager.email, OWNER_PASSWORD);
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/people");

  // Not offered the choice at all — a manager makes shop logins only.
  await expect(page.getByRole("radio", { name: /a manager/i })).toHaveCount(0);
  await expect(page.getByLabel("Which shop")).toBeVisible();

  /*
   * The check that matters. The radio being absent is presentation; this
   * rewrites the hidden field the way anybody with dev tools would, and the
   * server has to refuse it on its own.
   */
  await page.evaluate(() => {
    const input = document.querySelector('input[name="role"]') as HTMLInputElement | null;
    if (input) input.value = "MANAGER";
  });

  await page.getByLabel("Name", { exact: true }).fill("Sneaky manager");
  await page.getByLabel("Email", { exact: true }).fill(shop.email);
  await page.getByLabel("Phone", { exact: true }).fill(shop.phone);
  await page.getByLabel("Password", { exact: true }).fill(SHOP_PASSWORD);
  await page.getByRole("button", { name: /create the shop login/i }).click();

  await expect(page.getByText(/cannot create that kind of login/i)).toBeVisible();

  // And nothing was written.
  const made = await prisma.user.findUnique({ where: { email: shop.email } });
  expect(made).toBeNull();
});

test("the owner's own login is not on the list, so it cannot be switched off", async ({ page }) => {
  await signInAsOwner(page);
  await page.goto("/admin/people");

  /*
   * Matched on the address rather than the name: the side panel greets the
   * signed-in owner by name on every screen, so "Shahzad" being on the page
   * says nothing. His address appears only if there is a row for him — and an
   * owner row is a way to lock the business out of its own back office.
   */
  await expect(page.getByText(who().owner.email)).toHaveCount(0);
  await expect(page.getByText(/your own login is not on this list/i)).toBeVisible();
});
