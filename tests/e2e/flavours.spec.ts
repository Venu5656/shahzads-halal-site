import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../src/lib/auth/password";

/**
 * Switching one flavour off.
 *
 * The item-level stock control answers "is there any soda?". This answers
 * "is there any Dr Pepper?", and it had to exist before the drinks could
 * carry ten flavours instead of four: running out of one can is a nightly
 * event, and without this the only lever was switching off every soda,
 * which turns an empty case of Dr Pepper into refusing every drink order.
 *
 * The round trip is the whole test. A manager screen whose edits do not
 * reach the menu is worse than no screen, because he will believe it
 * worked and the kitchen will keep taking orders for a can that is not
 * in the fridge.
 */

const prisma = new PrismaClient();

test.describe.configure({ mode: "serial" });

const PASSWORD = "a good enough password";

const WHO = {
  desktop: { email: "flav-201@example.test", phone: "+12015551001", flavour: "Dr Pepper" },
  mobile: { email: "flav-973@example.test", phone: "+19735551001", flavour: "Sunkist Orange" },
} as const;

function who() {
  return WHO[test.info().project.name as keyof typeof WHO] ?? WHO.desktop;
}

async function wipeOwner() {
  const { email, phone } = who();
  await prisma.user.deleteMany({ where: { OR: [{ email }, { phone }] } });
}

/** Back on, and the record of it gone, whatever the test did. */
async function restore(name: string) {
  await prisma.option.updateMany({ where: { name }, data: { isAvailable: true } });
  await prisma.auditLog.deleteMany({ where: { action: { startsWith: "menu.option." } } });
}

async function signIn(page: Page) {
  const { email, phone } = who();
  await wipeOwner();
  await prisma.user.create({
    data: {
      name: "Shahzad",
      email,
      phone,
      passwordHash: await hashPassword(PASSWORD),
      emailVerifiedAt: new Date(),
      role: "OWNER",
    },
  });
  await page.goto("/login?password=1");
  await page.getByLabel("Email or mobile number").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/** The Soda row in the manager's list. */
function sodaRow(page: Page) {
  return page
    .locator("li")
    .filter({ has: page.getByText("Soda", { exact: true }) })
    .first();
}

test.afterAll(async () => {
  await wipeOwner();
  await prisma.$disconnect();
});

test("switches one flavour off, and the customer stops being offered it", async ({ page }) => {
  const { flavour } = who();

  try {
    await signIn(page);
    const row = sodaRow(page);
    await row.getByRole("button", { name: /^Flavours/ }).click();
    await row.getByRole("button", { name: flavour, exact: true }).click();

    await expect(page.getByText(`${flavour} is off.`)).toBeVisible();
    const after = await prisma.option.findFirstOrThrow({
      where: { name: flavour },
      select: { isAvailable: true },
    });
    expect(after.isAvailable).toBe(false);

    /*
     * The point of all of it: no longer orderable.
     *
     * Asserted on the RADIO, not on the page text. The card's description
     * names a few flavours as copy ("Coke, Dr Pepper, Sprite and more"), so
     * a page-wide text check would pass or fail on the blurb rather than on
     * what can actually be put in a basket.
     */
    await page.goto("/menu/soda");
    await expect(page.getByRole("radio", { name: flavour, exact: true })).toHaveCount(0);
    // And the rest of the fridge is untouched: one can off, not the lot.
    await expect(page.getByRole("radio", { name: "Coke", exact: true })).toHaveCount(1);
  } finally {
    await restore(flavour);
  }
});

test("puts it back on, and the customer can order it again", async ({ page }) => {
  const { flavour } = who();

  try {
    await prisma.option.updateMany({ where: { name: flavour }, data: { isAvailable: false } });

    await signIn(page);
    const row = sodaRow(page);
    // The closed row admits there is something off without being opened.
    await expect(row.getByRole("button", { name: /Flavours — 1 off/ })).toBeVisible();
    await row.getByRole("button", { name: /Flavours — 1 off/ }).click();
    await row.getByRole("button", { name: flavour, exact: true }).click();

    await expect(page.getByText(`${flavour} is back on.`)).toBeVisible();

    await page.goto("/menu/soda");
    await expect(page.getByRole("radio", { name: flavour, exact: true })).toHaveCount(1);
  } finally {
    await restore(flavour);
  }
});

test("leaves a record of who switched it off", async ({ page }) => {
  const { flavour } = who();

  try {
    await signIn(page);
    const row = sodaRow(page);
    await row.getByRole("button", { name: /^Flavours/ }).click();
    await row.getByRole("button", { name: flavour, exact: true }).click();
    await expect(page.getByText(`${flavour} is off.`)).toBeVisible();

    const log = await prisma.auditLog.findFirst({
      where: { action: "menu.option.off" },
      orderBy: { createdAt: "desc" },
    });
    expect(log).not.toBeNull();
    // Which flavour, in words, so nobody has to resolve an id six months on.
    expect(JSON.stringify(log?.oldValue)).toContain(flavour);
  } finally {
    await restore(flavour);
  }
});

test("warns before a flavour that several dishes share", async ({ page }) => {
  await signIn(page);

  // Soda owns its group outright, so there is nothing to warn about.
  const soda = sodaRow(page);
  await soda.getByRole("button", { name: /^Flavours/ }).click();
  await expect(soda.getByText(/Shared with/)).toHaveCount(0);

  /*
   * The label is matched on its stem because it carries a count when
   * anything is off — "Flavours — 2 off". That count is not incidental: a
   * row that is folded shut still has to admit there is something switched
   * off inside it, or a can stays off for a week because nobody opened the
   * row to look.
   */

  /*
   * A platter's sauce group is on most of the menu, and switching a sauce
   * off there takes it off all of them. That is the honest behaviour — the
   * alternative is per-dish option state, which is a bigger model than this
   * shop needs — so the screen has to say so before anybody taps.
   */
  const platter = page
    .locator("li")
    .filter({ has: page.getByText("Chicken over Rice", { exact: true }) })
    .first();
  await platter.getByRole("button", { name: /^Flavours/ }).click();

  /*
   * One warning per group, and a platter has four — rice, sauce, extras and
   * extra sauce are all shared with most of the menu. So this counts rather
   * than asserting visibility on what is deliberately several elements.
   */
  const warnings = platter.getByText(/Shared with \d+ other dishes/);
  expect(await warnings.count()).toBeGreaterThan(0);
  await expect(warnings.first()).toBeVisible();
});

test("a customer cannot switch a flavour off", async ({ page, request }) => {
  const { flavour } = who();
  const before = await prisma.option.findFirstOrThrow({
    where: { name: flavour },
    select: { id: true, isAvailable: true },
  });

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login/);

  await request.post("/admin", {
    form: { option: `${before.id}:off` },
    failOnStatusCode: false,
  });

  const after = await prisma.option.findFirstOrThrow({
    where: { id: before.id },
    select: { isAvailable: true },
  });
  expect(after.isAvailable).toBe(before.isAvailable);
});
