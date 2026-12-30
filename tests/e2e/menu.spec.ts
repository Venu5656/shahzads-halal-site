import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();





test.afterAll(async () => {
  await prisma.$disconnect();
});

// ------------------------------------------------------------- browsing

/**
 * Brings one dish on screen from whichever section it lives in.
 *
 * Retries the typing rather than waiting longer on one attempt. Several of
 * these tests mutate a dish in the database immediately beforehand, and the
 * first keystrokes can land while that page is still being re-rendered — at
 * which point the box holds the query but the list was filtered before it
 * arrived, and no amount of waiting fixes it.
 */
async function findDish(page: Page, name: string) {
  const card = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .first();

  await expect(async () => {
    await page.getByPlaceholder("Search").fill(name);
    await expect(card).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}


/**
 * Opens one dish. A phone navigates to the item's page; a desktop opens the
 * dialog. Either way the dish is ready once its ordering link is on screen.
 *
 * It searches rather than scrolling. The menu shows one section at a time
 * since the "All" tab went, so a dish is only on screen if its own section
 * happens to be open — and search is what replaced "All": it looks at the
 * whole menu whichever section that is.
 */
async function openItem(page: Page, name: string) {
  await page.goto("/menu");
  await findDish(page, name);
  await page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .first()
    .getByRole("button")
    .click();
  /*
   * Ready when the thing you order with is on screen.
   *
   * That used to be an "Order now" link out to the delivery page. Collection
   * is taken here now, so for all but a delivery customer it is the basket
   * button on the dish's own option form — and a dish that is off tonight
   * has neither, which is also a settled state worth opening.
   */
  await expect(
    page
      .getByRole("button", { name: /Add to basket/ })
      .or(page.getByRole("link", { name: /^(Order now|Call to order)/ }))
      .or(page.getByText(/off tonight/))
      .first(),
  ).toBeVisible();
}

test("lists the whole menu, filters by category and searches", async ({ page }) => {
  await page.goto("/menu");

  const cards = page.locator("article");
  // The menu opens on its first section rather than on all fifty-six dishes.
  await expect(page.getByRole("tab", { selected: true })).toContainText("Signature Platters");
  await expect(cards).toHaveCount(11);

  await page.getByRole("tab", { name: /^Gyros/ }).click();
  await expect(cards).toHaveCount(9);

  await page.getByRole("tab", { name: /^Sandwiches/ }).click();
  // Nine since the Grilled Chicken Sandwich joined.
  await expect(cards).toHaveCount(9);

  // The salad platter is one dish whose meat is a choice, and it sits with
  // the platters now rather than in a section of its own.
  await page.getByRole("tab", { name: /^Signature Platters/ }).click();
  await expect(cards).toHaveCount(11);

  // There is no "All" tab any more, and search is what replaced it: it
  // looks at the whole menu whichever section happens to be open.
  await page.getByPlaceholder("Search").fill("chapli");
  // Chicken, Beef and Mix chapli — as platters and as gyros.
  await expect(cards).toHaveCount(6);

  await page.getByPlaceholder("Search").fill("zzzz");
  await expect(page.getByText(/Nothing matches/)).toBeVisible();
});

test("shows the real prices, and marks the ones that vary", async ({ page }) => {
  await page.goto("/menu");

  await findDish(page, "Wings");
  const wings = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Wings", exact: true }) });
  await expect(wings).toContainText("from");
  await expect(wings).toContainText("$9.99");

  await findDish(page, "Lamb & Chicken Mix over Rice");
  const platter = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Lamb & Chicken Mix over Rice" }) });
  await expect(platter).toContainText("$13.99");
});

test("sells dips and drinks as their own items", async ({ page }) => {
  await page.goto("/menu");

  // The pots of sauce are sides now. Searching finds them wherever they live.
  // Through findDish, which retries the typing: a bare fill-then-assert
  // races the re-render, and this file has been caught by that before.
  // "Tahini Sauce", not "Tahini": the pot carries the word so a kitchen
  // ticket can tell it from the `- Tahini` printed under a dish.
  await findDish(page, "Tahini Sauce");
  await expect(
    page.locator("article").filter({
      has: page.getByRole("heading", { name: "Tahini Sauce", exact: true }),
    }),
  ).toContainText("$0.75");
  await page.getByPlaceholder("Search").fill("");

  // Waiting on the tab rather than on a count: clearing the search and
  // choosing a section are two renders, and asserting the count across the
  // gap between them is how this went flaky once.
  const drinks = page.getByRole("tab", { name: /^Beverages/ });
  await drinks.click();
  await expect(drinks).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("article")).toHaveCount(3);
  await expect(
    page.locator("article").filter({ has: page.getByRole("heading", { name: "Water" }) }),
  ).toContainText("$1.99");
});


test("shows the drinks as a grid of photographs, and words as a list", async ({ page }) => {
  /*
   * Ten flavours as full-width rows is about 520px of scrolling on a phone
   * to answer a question nobody is really reading — by the time somebody is
   * in the drinks they have decided they want one and are recognising a
   * brand, not discovering one. Three across turns ten rows into four.
   *
   * The pictures are what make that work, so this asserts they are actually
   * there. A silent fall back to a list of names would still pass every
   * other test in this file.
   */
  const tiles = page.locator("main label, dialog label").filter({ has: page.locator("img") });

  await openItem(page, "Soda");
  await expect(tiles).toHaveCount(10);

  /*
   * And the radio survived being hidden behind the tile. The picture is the
   * affordance, but a keyboard and a screen reader need the real control —
   * faking it with a div would have looked identical here and been
   * unusable without a mouse.
   */
  await expect(page.getByRole("radio", { name: "Dr Pepper", exact: true })).toHaveCount(1);

  // Seven bottles, same grid. These are the awkward photographs: dark tea
  // behind clear plastic, which is what the generator's keying gets wrong
  // when it gets anything wrong.
  await openItem(page, "Snapple");
  await expect(tiles).toHaveCount(7);
  await expect(page.getByRole("radio", { name: "Peach Tea", exact: true })).toHaveCount(1);

  /*
   * Every tile actually decoded. `src` alone proves nothing: a typo in a
   * slug, or a photo that was never generated, still renders an <img> with
   * a plausible URL and leaves a blank square in the grid. naturalWidth is
   * zero unless the browser really got the file.
   */
  const loaded = await tiles.locator("img").evaluateAll((imgs) =>
    imgs.map((img) => ({
      src: new URL((img as HTMLImageElement).src).pathname,
      width: (img as HTMLImageElement).naturalWidth,
    })),
  );
  expect(loaded).toHaveLength(7);
  for (const img of loaded) {
    expect(img.src).toMatch(/^\/img\/menu\/drinks\/[a-z0-9-]+\.webp$/);
    expect(img.width, `${img.src} did not load`).toBeGreaterThan(0);
  }

  /*
   * A group of words stays a list. Pictures are right for a brand you
   * recognise and wrong for a choice you have to read, so the grid must be
   * something a group opts into by having photographs — not the new
   * default that quietly reflows the sauces.
   */
  await openItem(page, "Chicken over Rice");
  await expect(page.getByRole("radio", { name: "Spicy rice", exact: true })).toHaveCount(1);
  await expect(tiles).toHaveCount(0);
});

test("a soda lists the flavours it comes in", async ({ page }) => {
  // The choice is made on DoorDash now, but a menu that does not say which
  // flavours exist is a worse menu than the board on the wall.
  await openItem(page, "Soda");
  const panel = page.locator("main, dialog").filter({ hasText: "Soda" }).first();
  for (const flavour of ["Coke", "Sprite"]) {
    await expect(panel).toContainText(flavour);
  }
});

test("shows an unpriced item honestly instead of pretending", async ({ page }) => {
  // Every item is priced today, so take one away to prove what happens when
  // the owner adds a dish before deciding what to charge for it.
  //
  // Both prices have to go. Since the three shops price separately, a dish
  // with no counter price still quotes a shop's own price where it has one —
  // which is deliberate, and means clearing the counter price alone no longer
  // makes anything unpriced.
  /*
   * Read the price before clearing it, and put THAT back.
   *
   * This used to restore a hardcoded 199, which quietly meant the suite
   * reset Snapple's price every time it ran — against whatever database it
   * was pointed at. The owner put the price up to $3.99 and the next test
   * run took it back down, which looked like the menu cache serving a
   * stale page and was not.
   */
  const snapple = await prisma.menuItem.findUniqueOrThrow({
    where: { slug: "snapple" },
    select: { id: true, basePriceCents: true, storePrices: true },
  });
  await prisma.menuItem.update({
    where: { slug: "snapple" },
    data: { basePriceCents: null },
  });
  await prisma.storePrice.deleteMany({ where: { menuItemId: snapple.id } });

  try {
    await page.goto("/menu");
    await findDish(page, "Snapple");
    const card = page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "Snapple", exact: true }) });
    await expect(card).toContainText("Ask in store");
    await expect(card.getByRole("button")).toBeDisabled();
  } finally {
    await prisma.menuItem.update({
      where: { slug: "snapple" },
      data: { basePriceCents: snapple.basePriceCents },
    });
    await prisma.storePrice.createMany({
      data: snapple.storePrices.map((row) => ({
        menuItemId: row.menuItemId,
        storeSlug: row.storeSlug,
        priceCents: row.priceCents,
      })),
      skipDuplicates: true,
    });
  }
});

test("says the platter extras and what each one adds", async ({ page }) => {
  await openItem(page, "Lamb over Rice");
  const panel = page.locator("main, dialog").filter({ hasText: "Lamb over Rice" }).first();
  // Leaving the salad off is free, and the menu has to say so rather than
  // leaving someone to find out at checkout.
  await expect(panel).toContainText("No salad");
  await expect(panel).not.toContainText("No salad +");
  // A paid extra shows its surcharge.
  await expect(panel).toContainText("+$3.00");
});

test("offers sauce on the side where a sauce belongs, and not elsewhere", async ({ page }) => {
  await openItem(page, "Lamb Gyro");
  await expect(page.getByText("Extra sauce on the side")).toBeVisible();

  await openItem(page, "Waffle Fries");
  await expect(page.getByText("Extra sauce on the side")).toHaveCount(0);
});

test("shows sides and drinks as add-ons under the mains, not as full cards", async ({ page }) => {
  await page.goto("/menu");

  /*
   * Through the search box, because a main and an add-on are never in the
   * same section — and the split between them is exactly what this test is
   * about. "chicken" brings back platters and gyros alongside the tenders
   * and nuggets from Sides.
   */
  await page.getByPlaceholder("Search").fill("chicken");

  const mainCard = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Chicken over Rice", exact: true }) });
  const addOnRow = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: /Chicken (Tenders|Nuggets)/ }) })
    .first();

  // A main gets a full photo box; an add-on gets a thumbnail. Measured rather
  // than asserted on class names, because the sizes are the point.
  //
  // Compared with each other rather than against a fixed number of pixels:
  // a main card is half the screen on a phone since the menu went to two
  // columns, so its photo is 128px there and 230px on a desktop. What has
  // to hold at both is that it dwarfs the thumbnail beside it.
  const mainPhoto = await mainCard.locator("img").boundingBox();
  const addOnPhoto = await addOnRow.locator("img").boundingBox();
  expect(addOnPhoto!.height).toBeLessThan(100);
  expect(mainPhoto!.height).toBeGreaterThan(addOnPhoto!.height * 1.5);

  // And the add-ons sit below everything you actually came in for.
  await expect(page.getByRole("heading", { name: "Add to your order" })).toBeVisible();
  const mainBox = await mainCard.boundingBox();
  const addOnBox = await addOnRow.boundingBox();
  expect(addOnBox!.y).toBeGreaterThan(mainBox!.y);

  // A row is a good deal shorter than a card — that is the whole point.
  expect(addOnBox!.height).toBeLessThan(mainBox!.height / 2);

  // A single add-on section drops the heading, since there is nothing left
  // for the add-ons to sit under.
  await page.getByPlaceholder("Search").fill("");
  await page.getByRole("tab", { name: /^Sides/ }).click();
  await expect(page.getByRole("heading", { name: "Add to your order" })).toHaveCount(0);
  await expect(
    page.locator("article").filter({ has: page.getByRole("heading", { name: "Fries", exact: true }) }),
  ).toBeVisible();
});


// ----------------------------------------------------------- the cart







// ------------------------------------------------- carrying the cart over



// ------------------------------------------------------------ sold out

test("marks a sold-out dish and will not send anyone to order it", async ({ page }) => {
  const soldOutUntil = new Date(Date.now() + 60 * 60 * 1000);
  await prisma.menuItem.update({
    where: { slug: "onion-rings" },
    data: { outOfStockUntil: soldOutUntil },
  });

  try {
    await page.goto("/menu");
    await findDish(page, "Onion Rings");
    const card = page.locator("article").filter({ hasText: "Onion Rings" });
    await expect(card).toContainText("Sold out");

    // The item's own page says so too, and offers no way to order it:
    // sending somebody to DoorDash for a dish the kitchen ran out of is
    // worse than saying so here.
    //
    // Scoped to <main> on purpose. The header carries its own "Order now" for
    // the shop as a whole, which should stay: the kitchen is open, it is this
    // one dish that is off. What must not exist is a way to order THIS dish.
    await page.goto("/menu/onion-rings");
    await expect(page.locator("main")).toContainText("Sold out");
    await expect(page.locator("main").getByRole("link", { name: /^Order now/ })).toHaveCount(0);
  } finally {
    await prisma.menuItem.update({
      where: { slug: "onion-rings" },
      data: { outOfStockUntil: null },
    });
  }
});


// ------------------------------------------------------- the homepage

test("the homepage teaser is the real menu now", async ({ page }) => {
  await page.goto("/");
  // The homepage stage is drawn from the database, not a hand-kept list.
  const stage = page.getByRole("region", { name: "Tonight's platters" });
  expect(await stage.locator("li").count()).toBeGreaterThanOrEqual(8);
  await expect(stage.getByRole("heading", { level: 2 })).toBeVisible();

  /*
   * These are NEW BRUNSWICK's prices, which is what somebody who has not
   * picked a shop sees.
   *
   * They used to be the printed counter prices, and they were wrong in both
   * directions against what a customer actually paid — Falafel on Pita read
   * $10.99 here and cost $8.99 on the ordering page. They are the ordering
   * prices now, so the number a customer reads is the number they pay.
   */
  await page.goto("/menu");
  const card = (name: string) =>
    page.locator("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  // Searched one at a time: these five live in five different sections, and
  // the menu shows one section at a time now.
  for (const [name, price] of [
    ["Falafel on Pita", "$8.99"],
    ["Beef Chapli Kabab over Rice", "$13.99"],
    ["Chapli Kabab Mix over Rice", "$13.99"],
    ["Double Cheese Burger", "$10.99"],
    ["Baklava", "$5.99"],
  ] as const) {
    await findDish(page, name);
    await expect(card(name)).toContainText(price);
  }
  await page.goto("/");

});
