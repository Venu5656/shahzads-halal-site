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
const PATERSON = storeBySlug("paterson");

/** Open the picker and choose a shop by name. */
async function chooseShop(page: Page, name: string) {
  await page.locator("header details summary").click();
  await page.locator("header details").getByRole("button", { name: new RegExp(name) }).click();
  // Choosing re-renders the page, which is also what closes the panel.
  await expect(page.locator("header details summary")).toContainText(name);
}

/** The dish page's own order link, not the header's. */
function dishOrderLink(page: Page) {
  return page.locator("main").getByRole("link", { name: /^Order now/ });
}

test("starts somebody who has not chosen at one shop rather than nowhere", async ({ page }) => {
  await page.goto("/menu/chicken-over-rice");
  await expect(page.locator("header details summary")).toContainText(NB.name);
  await expect(dishOrderLink(page)).toHaveAttribute(
    "href",
    new RegExp(NB.doordashStoreId),
  );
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
  await expect(page.locator("main")).toContainText(`at ${PATERSON.name}`);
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
  await expect(page.locator("main")).toContainText(`Opens the ${NB.name} menu`);
});

test("never drops a delivery customer into pickup mode", async ({ page }) => {
  // The links DoorDash issued all carried ?pickup=true, and all three shops
  // deliver.
  await page.goto("/menu/chicken-over-rice");
  const href = await dishOrderLink(page).getAttribute("href");
  expect(new URL(href!).searchParams.has("pickup")).toBe(false);
});
