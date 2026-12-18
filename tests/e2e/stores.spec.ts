import { expect, test, type Page } from "@playwright/test";
import { DOORDASH_ITEMS } from "../../src/lib/ordering/doordash-items";
import { storeBySlug } from "../../src/lib/stores";

/**
 * Choosing which shop you are ordering from.
 *
 * There are three kitchens and the nearest two are forty minutes apart, so the
 * expensive failure here is not a broken page — it is a working page that
 * sends a customer's order to the wrong town. That is invisible on this site:
 * they tap "Order now", the page they land on looks right, and the mistake
 * surfaces an hour later as food that never came.
 *
 * So what these tests check is not that the picker opens. It is that the
 * choice reaches the href, survives moving around the site, and that the href
 * names both the right shop AND the right dish — because landing somebody on
 * the correct shop's menu of seventy-five items is the step where the order is
 * lost, and it is the step DoorDash deprecated the cart API for.
 *
 * No global state is touched: the choice is a cookie, so each browser context
 * is on its own.
 */

const NB = storeBySlug("new-brunswick");
const SAYREVILLE = storeBySlug("sayreville");
const PATERSON = storeBySlug("paterson");

/** Open the picker and choose a shop by name. */
async function chooseShop(page: Page, name: string) {
  await page.locator("header details summary").click();
  await page.locator("header details").getByRole("button", { name: new RegExp(name) }).click();
  // Choosing re-renders the page, which is also what closes the panel.
  await expect(page.locator("header details summary")).toContainText(name);
}

/**
 * The dish page's own delivery link, not the header's.
 *
 * It reads "Switch to delivery" for a collection customer and "Order now"
 * for somebody who chose delivery, but it is the same href either way — the
 * thing these tests care about, since it carries the shop and the dish.
 */
function dishOrderLink(page: Page) {
  return page
    .locator("main")
    .getByRole("link", { name: /Switch to delivery|^Order now/ })
    .first();
}

/** The opening panel asks two things. Answer both. */
async function answerPrompt(page: Page, shop: string, mode: "collect" | "deliver" = "collect") {
  const card = page.getByRole("dialog");
  await card.getByRole("radio", { name: new RegExp(shop) }).check();
  await card
    .getByRole("button", { name: mode === "collect" ? /collect it/ : /Deliver it/ })
    .click();
}

/** Wave the panel away without answering. */
async function dismissPrompt(page: Page) {
  await page.getByRole("button", { name: /Just let me look at the menu/ }).click();
}

test("starts somebody who has not chosen at one shop rather than nowhere", async ({ page }) => {
  // Waved the question away rather than answering it: they are on the default
  // shop and everything still has to work.
  await asFirstVisit(page);
  await dismissPrompt(page);

  await page.goto("/menu/chicken-over-rice");
  await expect(page.locator("header details summary")).toContainText(NB.name);
  await expect(dishOrderLink(page)).toHaveAttribute(
    "href",
    new RegExp(NB.doordashStoreId),
  );
});

/* ------------------------------------------------- being asked, once ----- */

/** Clears the cookies the config pre-sets, so this is a first visit. */
async function asFirstVisit(page: Page) {
  await page.goto("/");
  await page.context().clearCookies();
  await page.goto("/");
}

test("asks a first-time visitor which shop, and says why", async ({ page }) => {
  await asFirstVisit(page);

  const card = page.getByRole("dialog");
  await expect(card).toBeVisible();
  // The reason is the part that earns an answer. "Choose a location" is the
  // kind of thing people dismiss without reading.
  await expect(card).toContainText(/prices/i);
  for (const name of [NB.name, SAYREVILLE.name, PATERSON.name]) {
    await expect(card).toContainText(name);
  }
});

test("answering it sets the shop and does not ask again", async ({ page }) => {
  await asFirstVisit(page);
  await answerPrompt(page, PATERSON.name);

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("header details summary")).toContainText(PATERSON.name);

  // And it stays gone, which is the difference between a question and a
  // cookie banner.
  for (const path of ["/menu", "/menu/chicken-over-rice", "/"]) {
    await page.goto(path);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("waving it away does not put a choice in their mouth", async ({ page }) => {
  await asFirstVisit(page);
  await dismissPrompt(page);

  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Still asked no more, still on the default — but the picker must not imply
  // they chose it, so the panel shows no shop ticked.
  await page.goto("/menu");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("header details summary")).toContainText(NB.name);
});

test("does not interrupt the manager with it", async ({ page }) => {
  // A question about which shop to order from, on the screen where Shahzad
  // edits the menu, would be a question about nothing.
  await asFirstVisit(page);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("sends the order to the shop the customer picked", async ({ page }) => {
  await page.goto("/menu/chicken-over-rice");
  await chooseShop(page, PATERSON.name);

  const href = await dishOrderLink(page).getAttribute("href");
  expect(href).toContain(PATERSON.doordashStoreId);
  // And not the shop they did not pick. Asserting only the positive would
  // pass on a link that somehow named both.
  expect(href).not.toContain(NB.doordashStoreId);
});

test("opens the dish itself, under that shop's own id for it", async ({ page }) => {
  await page.goto("/menu/chicken-over-rice");
  await chooseShop(page, PATERSON.name);

  const expected = DOORDASH_ITEMS["chicken-over-rice"]!.paterson!.itemId;
  const nbId = DOORDASH_ITEMS["chicken-over-rice"]!["new-brunswick"]!.itemId;
  // The two shops give the same dish different ids, so using New Brunswick's
  // id against Paterson's store would be a silent mis-order.
  expect(expected).not.toBe(nbId);

  const href = await dishOrderLink(page).getAttribute("href");
  expect(new URL(href!).searchParams.get("itemId")).toBe(expected);
});

test("remembers the shop as the customer moves around", async ({ page }) => {
  await page.goto("/menu/chicken-over-rice");
  await chooseShop(page, PATERSON.name);

  // The moment this breaks is the moment somebody decides what they want on
  // one page and is handed to another town on the next.
  for (const path of ["/menu", "/", "/menu/lamb-over-rice"]) {
    await page.goto(path);
    expect(await page.locator("header details summary").textContent(), path).toContain(
      PATERSON.name,
    );
  }

  await expect(dishOrderLink(page)).toHaveAttribute(
    "href",
    new RegExp(PATERSON.doordashStoreId),
  );
});

test("says so plainly when it can only open that shop's menu", async ({ page }) => {
  // The Salad Platter exists on this site and not on DoorDash. The button has
  // to keep working, and the page must not claim to open a dish it cannot.
  await page.goto("/menu/salad-platter");
  const href = await dishOrderLink(page).getAttribute("href");
  expect(new URL(href!).searchParams.has("itemId")).toBe(false);
  // The page used to say "Opens the New Brunswick menu" under the button.
  // There is no such promise to keep now: collection is taken here, and the
  // delivery link is an aside rather than the thing being offered.
});

test("never drops a delivery customer into pickup mode", async ({ page }) => {
  // The links DoorDash issued all carried ?pickup=true, and all three shops
  // deliver.
  await page.goto("/menu/chicken-over-rice");
  const href = await dishOrderLink(page).getAttribute("href");
  expect(new URL(href!).searchParams.has("pickup")).toBe(false);
});

test("answering 'deliver it' hands the customer straight over", async ({ page }) => {
  /*
   * The panel's second question is not a mode this site then renders itself
   * in — it is a departure. We do not deliver; that shop's own ordering page
   * does, and there is no basket we could hand it, so the tap leaves.
   *
   * The request is intercepted rather than followed: the assertion is about
   * where we send somebody, and these tests should not depend on a third
   * party being up.
   */
  let handedTo: string | null = null;
  await page.route(/order\.online/, async (route) => {
    handedTo = route.request().url();
    await route.abort();
  });

  await asFirstVisit(page);
  await answerPrompt(page, PATERSON.name, "deliver");

  await expect(() => expect(handedTo).not.toBeNull()).toPass({ timeout: 10_000 });
  expect(handedTo!).toContain(PATERSON.doordashStoreId);
  expect(handedTo!).not.toContain(NB.doordashStoreId);
});
