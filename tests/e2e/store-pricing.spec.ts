import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../src/lib/auth/password";
import { storeBySlug } from "../../src/lib/stores";

/**
 * Showing each shop its own prices.
 *
 * The site used to show one number to everybody and was wrong in both
 * directions: dearer than the ordering page on eleven dishes, CHEAPER on six.
 * Falafel on Pita read $10.99 here and cost $8.99 there, which talks a
 * customer out of a dish that was already cheaper than they thought.
 *
 * Three things have to hold, and only the first is obvious:
 *
 *   1. the price follows the shop the customer picked.
 *   2. a dish with no price of its own at that shop still quotes the counter
 *      price. If the fallback broke, fifty dishes would read "Ask in store" at
 *      two of the three shops and nothing would look broken.
 *   3. the price a customer reads is the price the button takes them to. That
 *      is the whole claim being made, and it is the one a stale DoorDash menu
 *      breaks silently.
 *
 * These write to the shared Postgres, so the suite is serial and every test
 * puts back what it changed.
 */

const prisma = new PrismaClient();

test.describe.configure({ mode: "serial" });

const PASSWORD = "a good enough password";

const WHO = {
  desktop: { email: "price-201@example.test", phone: "+12015550777" },
  mobile: { email: "price-973@example.test", phone: "+19735550777" },
} as const;

function who() {
  return WHO[test.info().project.name as keyof typeof WHO] ?? WHO.desktop;
}

const NB = storeBySlug("new-brunswick");
const SAYREVILLE = storeBySlug("sayreville");
const PATERSON = storeBySlug("paterson");

/**
 * The headline price on a dish's own page, as a customer who picked that shop
 * would read it.
 *
 * The existing cookie is cleared first. addCookies APPENDS, so setting "store"
 * twice leaves two of them and the server reads whichever comes first — which
 * silently made this helper report the previous shop's price.
 */
async function priceOn(page: Page, slug: string, store: string) {
  await page.goto("/menu");
  const origin = new URL(page.url()).origin;
  await page.context().clearCookies({ name: "store" });
  await page.context().addCookies([{ name: "store", value: store, url: origin }]);
  await page.goto(`/menu/${slug}`);
  /*
   * Read out of the page's text rather than matched as a whole element.
   *
   * A dish with paid options prints "from $12.99", so the figure is a text
   * node beside the word rather than an element of its own — an exact-match
   * locator found nothing and the helper hung. The headline price is the
   * first money on the page; the option surcharges come after it.
   */
  const main = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  return main.match(/\$\d+\.\d\d/)?.[0] ?? "";
}

async function wipeOwner() {
  const { email, phone } = who();
  await prisma.user.deleteMany({ where: { OR: [{ email }, { phone }] } });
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
  // The password form is behind ?password=1 now; the plain page
  // leads with the code a customer gets emailed.
  await page.goto("/login?password=1");
  await page.getByLabel("Email or mobile number").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test.afterAll(async () => {
  await wipeOwner();
  await prisma.$disconnect();
});

test("quotes each shop its own price for the same dish", async ({ page }) => {
  // Seeded from DoorDash: Sayreville charges more for platters.
  await page.goto("/menu/chicken-over-rice");
  const nb = await priceOn(page, "chicken-over-rice", "new-brunswick");
  const sayreville = await priceOn(page, "chicken-over-rice", "sayreville");
  const paterson = await priceOn(page, "chicken-over-rice", "paterson");

  expect(nb).not.toBe(sayreville);
  expect(new Set([nb, sayreville, paterson]).size).toBeGreaterThan(1);
});

test("falls back to the counter price rather than going silent", async ({ page }) => {
  // The Salad Platter has no DoorDash counterpart and so no shop price. It
  // must still quote a number at every shop.
  await page.goto("/menu/salad-platter");
  for (const store of [NB, SAYREVILLE, PATERSON]) {
    const price = await priceOn(page, "salad-platter", store.slug);
    expect(price, store.slug).toMatch(/^\$\d+\.\d\d$/);
  }
});

test("the price a customer reads is the shop the button opens", async ({ page }) => {
  // The claim the whole feature makes. A price from one shop beside a link to
  // another is the one failure that looks completely fine.
  await page.goto("/menu");
  await page.context().clearCookies({ name: "store" });
  await page.context().addCookies([
    { name: "store", value: "sayreville", url: new URL(page.url()).origin },
  ]);
  await page.goto("/menu/philly-cheesesteak");

  // The delivery link reads "Switch to delivery" for a collection customer,
  // which is everybody who has not said otherwise. Same href either way, and
  // the href is the claim being tested.
  const href = await page
    .locator("main")
    .getByRole("link", { name: /Switch to delivery|^Order now/ })
    .first()
    .getAttribute("href");
  expect(href).toContain(SAYREVILLE.doordashStoreId);
  expect(href).not.toContain(NB.doordashStoreId);
});

test("the manager edits one shop without touching the others", async ({ page }) => {
  const slug = "waffle-fries";
  const before = await prisma.menuItem.findUniqueOrThrow({
    where: { slug },
    select: { id: true, name: true, basePriceCents: true },
  });

  try {
    await signIn(page);

    // Pick Paterson, then change this dish's price there.
    await page.getByRole("link", { name: new RegExp(`^${PATERSON.name}`) }).click();
    await expect(page.locator("main")).toContainText(`Editing`);

    const row = page.locator("li").filter({ has: page.getByText(before.name, { exact: true }) }).first();
    await row.getByLabel(`Price in dollars at ${PATERSON.name}`).fill("7.25");
    await row.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row.getByRole("status")).toContainText(PATERSON.name);

    // Paterson moved; the other two did not.
    const rows = await prisma.storePrice.findMany({ where: { menuItemId: before.id } });
    expect(rows.find((r) => r.storeSlug === "paterson")?.priceCents).toBe(725);
    const base = await prisma.menuItem.findUniqueOrThrow({
      where: { slug },
      select: { basePriceCents: true },
    });
    expect(base.basePriceCents).toBe(before.basePriceCents);

    // And the customer sees it at Paterson only.
    expect(await priceOn(page, slug, "paterson")).toBe("$7.25");
    expect(await priceOn(page, slug, "new-brunswick")).not.toBe("$7.25");

    // The history says which shop, which is the question somebody asks.
    const change = await prisma.priceChange.findFirst({
      where: { menuItemId: before.id, storeSlug: "paterson" },
      orderBy: { createdAt: "desc" },
    });
    expect(change?.newPriceCents).toBe(725);
  } finally {
    await prisma.priceChange.deleteMany({ where: { menuItemId: before.id } });
    await prisma.storePrice.deleteMany({ where: { menuItemId: before.id, storeSlug: "paterson" } });
  }
});

test("emptying a shop's box returns it to the counter price, not to unpriced", async ({ page }) => {
  // The distinction that matters: emptying one shop's box must never be a way
  // to accidentally make a dish unorderable there.
  const slug = "curly-fries";
  const item = await prisma.menuItem.findUniqueOrThrow({
    where: { slug },
    select: { id: true, name: true, basePriceCents: true },
  });

  try {
    await prisma.storePrice.create({
      data: { menuItemId: item.id, storeSlug: "paterson", priceCents: 888 },
    });
    await signIn(page);
    await page.getByRole("link", { name: new RegExp(`^${PATERSON.name}`) }).click();

    const row = page.locator("li").filter({ has: page.getByText(item.name, { exact: true }) }).first();
    const box = row.getByLabel(`Price in dollars at ${PATERSON.name}`);
    await expect(box).toHaveValue("8.88");
    await box.fill("");
    await row.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row.getByRole("status")).toContainText("counter price");

    expect(
      await prisma.storePrice.findMany({ where: { menuItemId: item.id, storeSlug: "paterson" } }),
    ).toHaveLength(0);

    const shown = await priceOn(page, slug, "paterson");
    expect(shown).toBe(`$${(item.basePriceCents! / 100).toFixed(2)}`);
  } finally {
    await prisma.priceChange.deleteMany({ where: { menuItemId: item.id } });
    await prisma.storePrice.deleteMany({ where: { menuItemId: item.id, storeSlug: "paterson" } });
  }
});
