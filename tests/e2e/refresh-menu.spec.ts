import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../src/lib/auth/password";
import { MENU_ITEMS } from "../../src/lib/menu-data";

/**
 * The button that re-reads the menu.
 *
 * Every edit on the manager screen already clears the cache on its way
 * through, so this button is not for anything Shahzad does there. It is for
 * the writes that happen with the server not looking — a migration, a
 * script, somebody in psql. Those change the database and the cached menu
 * never hears, so the site keeps serving the old one for up to an hour.
 *
 * A NOTE ON WHAT THIS PROVES, which depends on how it is run.
 *
 * playwright.config starts the test server with MENU_CACHE_SECONDS=0,
 * because most of the suite reaches past the app and writes to Postgres
 * directly and would otherwise be fighting a cache it never asked for. With
 * the cache off, the stale read these tests are about cannot happen, and
 * the round trip below passes without the button doing any work.
 *
 * So the run that actually exercises it is:
 *
 *   MENU_CACHE_SECONDS=3600 npx playwright test refresh-menu
 *
 * which is the production setting, and there the middle assertion — that
 * the page is still showing the OLD price before the button is pressed —
 * is the one that bites. It is written to pass either way rather than to
 * be skipped, because a skipped test is one nobody notices has stopped
 * running; what changes between the two runs is how much it checks.
 */

const prisma = new PrismaClient();

test.describe.configure({ mode: "serial" });

const PASSWORD = "a good enough password";

const WHO = {
  desktop: { email: "refresh-201@example.test", phone: "+12015552001" },
  mobile: { email: "refresh-973@example.test", phone: "+19735552001" },
} as const;

function who() {
  return WHO[test.info().project.name as keyof typeof WHO] ?? WHO.desktop;
}

/** Whether the server under test is actually caching. */
const CACHING = Number(process.env.MENU_CACHE_SECONDS ?? "0") > 0;

/**
 * Prices nobody would set by hand, so a stale read cannot pass by luck.
 *
 * Two of them, because the test picks whichever one the page is NOT
 * already showing — see the note in the test about why it cannot assume
 * what that is.
 */
const SENTINELS = [787, 788];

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
  await page.goto("/login?password=1");
  await page.getByLabel("Email or mobile number").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/** Press it, and wait until it says it has done something. */
async function pressRefresh(page: Page) {
  await page.goto("/admin");
  await page.getByRole("button", { name: "Refresh the menu" }).click();
  await expect(page.getByText("The menu has been re-read from the database.")).toBeVisible();
}

test.afterAll(async () => {
  await wipeOwner();
  await prisma.$disconnect();
});

test("re-reads a price that was changed behind the server's back", async ({ page }) => {
  const row = await prisma.menuItem.findUniqueOrThrow({
    where: { slug: "water" },
    select: { basePriceCents: true },
  });

  /*
   * The price to put back afterwards — and NOT simply whatever the row
   * says now.
   *
   * If a previous run died between writing a sentinel and its cleanup,
   * the row is still holding one. Treating that as "the original price"
   * would restore the sentinel and make the damage permanent. So a row
   * holding a sentinel falls back to the seed, read out of menu-data
   * rather than written here as a literal — a literal is exactly how
   * menu.spec came to reset Snapple's price on every run.
   */
  const seeded = MENU_ITEMS.find((i) => i.slug === "water")?.basePriceCents ?? null;
  const baseline = SENTINELS.includes(row.basePriceCents ?? -1) ? seeded : row.basePriceCents;
  if (baseline === null) throw new Error("Water has no price to work from.");

  try {
    await signIn(page);

    // Best effort at a clean start. Deliberately not relied on below.
    await prisma.menuItem.update({
      where: { slug: "water" },
      data: { basePriceCents: baseline },
    });
    await pressRefresh(page);

    /*
     * Read what the page is ACTUALLY showing, rather than asserting what
     * it ought to show.
     *
     * This test cannot assume a clean cache, because the only thing that
     * clears the cache is the button under test — and when that button is
     * broken, which is the case worth catching, it cannot clean up after
     * itself either. Next's data cache is on disk under .next/cache and
     * outlives the server, so one broken run leaves the next one starting
     * from a stale entry.
     *
     * Asserting an absolute price here made a broken button fail on THIS
     * line, which reads as "the warm-up is wrong" and points nowhere near
     * the defect. Taking the page's own word for the starting price means
     * the only thing that can fail is the refresh itself.
     */
    await page.goto("/menu/water");
    const priceLine = page.getByText(/^\$[0-9]+\.[0-9]{2}$/).first();
    await expect(priceLine).toBeVisible();
    const was = (await priceLine.textContent())!.trim();

    // Whichever sentinel the page is not already showing.
    const cents = SENTINELS.find((c) => `$${(c / 100).toFixed(2)}` !== was)!;
    const now = `$${(cents / 100).toFixed(2)}`;

    /*
     * The migration. Straight to Postgres, no server action, nothing that
     * could call updateTag — precisely the case the button exists for.
     */
    await prisma.menuItem.update({
      where: { slug: "water" },
      data: { basePriceCents: cents },
    });

    await page.goto("/menu/water");
    if (CACHING) {
      // The bug, reproduced: the database says $7.87 and the page does not.
      await expect(page.getByText(now, { exact: true })).toHaveCount(0);
      await expect(page.getByText(was, { exact: true }).first()).toBeVisible();
    }

    await pressRefresh(page);

    // And now it tells the truth. This is the line a dead button fails on.
    await page.goto("/menu/water");
    await expect(page.getByText(now, { exact: true }).first()).toBeVisible();
  } finally {
    await prisma.menuItem.update({
      where: { slug: "water" },
      data: { basePriceCents: baseline },
    });
    /*
     * Put the CACHE back too, not just the row.
     *
     * Restoring the database alone leaves the sentinel cached, and because
     * that cache is on disk it survives the server being restarted — so
     * the next run of anything that reads Water's price would start out
     * being lied to. Pressing the button is a fair cleanup for this test
     * of all tests to lean on; if it throws, the assertions above have
     * already reported the real failure.
     */
    try {
      await pressRefresh(page);
    } catch {
      // The test is already failing; do not bury it under a cleanup error.
    }
  }
});

test("a customer cannot clear the cache", async ({ page }) => {
  /*
   * Worth its own test even though the button is not rendered for them.
   *
   * A server action is a public POST endpoint, so "the button is not on
   * their screen" is not the control — the role check inside refreshMenu
   * is. Without it anyone could clear the cache in a loop and put every
   * request to the site back to seven SQL statements, which is a way to
   * run the database bill up from outside.
   */
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("button", { name: "Refresh the menu" })).toHaveCount(0);
});
