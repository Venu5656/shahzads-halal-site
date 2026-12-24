import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../src/lib/auth/password";

/**
 * Getting into the kitchen, and getting into the back office.
 *
 * The thing worth proving end to end is the shop's actual morning: six
 * digits on a tablet, the queue, log off at close. And the thing worth
 * proving about the manager's side is that changing the PIN really does
 * revoke it — a new PIN that left last night's tablet signed in would
 * revoke nothing, and that is the only revocation this design has.
 *
 * The privilege matrix is checked exhaustively and cheaply in
 * tests/unit/people-policy.test.ts, and the PIN rules in
 * tests/unit/pin-policy.test.ts. What is here is the half those cannot
 * see: the session, the keypad, and the refusal of a form edited in the
 * browser.
 */

const prisma = new PrismaClient();

test.describe.configure({ mode: "serial" });

const OWNER_PASSWORD = "a good enough password";
const PIN = "481902";
const NEW_PIN = "730514";

/** Separate identities and shops per project, so desktop and mobile never collide. */
const WHO = {
  desktop: {
    owner: { email: "people-owner-201@example.test", phone: "+12015550701" },
    manager: { email: "people-mgr-201@example.test", phone: "+12015550702" },
    shop: "sayreville",
    shopName: "Sayreville",
  },
  mobile: {
    owner: { email: "people-owner-973@example.test", phone: "+19735550701" },
    manager: { email: "people-mgr-973@example.test", phone: "+19735550702" },
    shop: "paterson",
    shopName: "Paterson",
  },
} as const;

function who() {
  return WHO[test.info().project.name as keyof typeof WHO] ?? WHO.desktop;
}

async function wipe() {
  const w = who();
  const emails = [w.owner.email, w.manager.email];
  const phones = [w.owner.phone, w.manager.phone];
  const rows = await prisma.user.findMany({
    where: { OR: [{ email: { in: emails } }, { phone: { in: phones } }] },
    select: { id: true },
  });
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    await prisma.auditLog.deleteMany({
      where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] },
    });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.kitchenSession.deleteMany({ where: { storeSlug: w.shop } });
  await prisma.loginAttempt.deleteMany({ where: { identifier: `kitchen-pin:${w.shop}` } });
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

/** Put a known PIN on this project's shop, bypassing the manager screen. */
async function givePin(pin: string) {
  await prisma.storeSettings.update({
    where: { storeSlug: who().shop },
    data: { kitchenPinHash: await hashPassword(pin), kitchenPinSetAt: new Date() },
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

/** Tap a PIN into the keypad, choosing the shop first if there is a choice. */
/**
 * Tap a PIN in the way staff do, and do not let a dropped tap pass as a
 * wrong PIN.
 *
 * The keypad submits itself on the sixth digit, so a click that lands
 * before the page is interactive silently costs a digit — the form never
 * submits, no attempt is recorded, and a test counting attempts fails
 * somewhere else entirely. That is what made the lockout test flake.
 *
 * So: wait for the keypad before touching it, and check the dots agree
 * with what was typed before expecting anything of the result.
 */
async function tapPin(page: Page, pin: string, shopName = who().shopName) {
  await page.goto("/kitchen");

  const firstKey = page.getByRole("button", { name: pin[0]!, exact: true });
  await firstKey.waitFor({ state: "visible" });

  const picker = page.getByLabel("Which shop");
  if (await picker.count()) await picker.selectOption({ label: shopName });

  for (const [i, digit] of [...pin].entries()) {
    await page.getByRole("button", { name: digit, exact: true }).click();
    /*
     * The dots are the only honest report of how many digits landed — but
     * only up to the fifth. The keypad submits itself on the sixth and
     * clears, so "6 of 6" is a state that may never be observable.
     */
    if (i < pin.length - 1) {
      await expect(page.getByLabel(`${i + 1} of ${pin.length} digits`)).toBeVisible();
    }
  }
}

test.beforeEach(async () => {
  await wipe();
  await makeOwner();
});

test.afterAll(async () => {
  await wipe();
  await prisma.$disconnect();
});

test("the shop taps its PIN in, works the queue, and logs off at close", async ({ page }) => {
  await givePin(PIN);

  // Locked is the ordinary state every morning, so it is the keypad and not
  // a refusal.
  await page.goto("/kitchen");
  await expect(page.getByText(/tap the shop's pin/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Log off" })).toHaveCount(0);

  await tapPin(page, PIN);

  // In, on its own shop, with no manager rail anywhere near it.
  await expect(page.getByRole("button", { name: "Log off" })).toBeVisible();
  await expect(page.getByText(who().shopName).first()).toBeVisible();

  /*
   * The tablet is the shop floor, and the back office is shut to it. It is
   * bounced to the login rather than given a 404, because a PIN session is
   * not a signed-in user at all — there is nobody whose role could be
   * wrong, so the gate asks it to log in as somebody.
   */
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login/);

  // Log off at close, and it is back to the keypad.
  await page.goto("/kitchen");
  await page.getByRole("button", { name: "Log off" }).click();
  await expect(page.getByText(/tap the shop's pin/i)).toBeVisible();
});

test("the kitchen screen takes a PIN from everybody, manager included", async ({ page }) => {
  const { manager } = who();
  await givePin(PIN);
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

  /*
   * Being signed in used to walk straight past the keypad, which read as
   * a convenience and was a trap: the shop floor is a tablet on a counter,
   * and the moment anybody signed into the back office in its browser it
   * stopped asking for the PIN AND lost its "Log off" button — a full
   * back-office session left on the counter all night with no way to end
   * it. One way in now, for everyone.
   */
  await page.goto("/kitchen");
  await expect(page.getByText(/tap the shop's pin/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Log off" })).toHaveCount(0);

  // Not a dead end: they are told where their own copy of the queue is.
  await expect(page.getByRole("link", { name: /the same queue is in the back office/i })).toBeVisible();

  // And the PIN still lets them in, with the shift button every shift has.
  await tapPin(page, PIN);
  await expect(page.getByRole("button", { name: "Log off" })).toBeVisible();
});

test("a tablet cannot point itself at another shop's orders", async ({ page }) => {
  await givePin(PIN);
  await tapPin(page, PIN);
  await expect(page.getByRole("button", { name: "Log off" })).toBeVisible();

  /*
   * The PIN session fixes the shop. Asking for a different one in the URL is
   * refused outright rather than quietly corrected, because a silent
   * redirect hides both an honest bug and a deliberate probe.
   */
  const other = who().shop === "paterson" ? "sayreville" : "paterson";
  const res = await page.goto(`/kitchen?shop=${other}`);
  expect(res?.status()).toBe(404);
});

test("a wrong PIN is refused, and the shop is locked out after five", async ({ page }) => {
  await givePin(PIN);

  await tapPin(page, "999111");
  await expect(page.getByText(/isn't right/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Log off" })).toHaveCount(0);

  // Four more, which uses up the five tries a shop gets.
  for (let i = 0; i < 4; i += 1) await tapPin(page, "999111");

  /*
   * The sixth is refused before the PIN is even looked at — and the right
   * PIN is used here deliberately, because a lockout that let the correct
   * one through would be no lockout at all. Six digits is a hundred
   * thousand guesses; this limit, not the length, is what makes it safe.
   */
  await tapPin(page, PIN);
  await expect(page.getByText(/too many wrong tries/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Log off" })).toHaveCount(0);
});

test("changing the PIN logs off the tablet that is already signed in", async ({ page, browser }) => {
  await givePin(PIN);

  const context = await browser.newContext();
  const tablet = await context.newPage();
  await tapPin(tablet, PIN);
  await expect(tablet.getByRole("button", { name: "Log off" })).toBeVisible();

  // The manager changes it while the tablet sits there signed in.
  await signInAsOwner(page);
  await page.goto("/admin/people");
  const card = page.locator("li").filter({ hasText: who().shopName }).first();
  await card.getByRole("button", { name: /change the pin|set a pin/i }).click();
  await card.getByLabel("New PIN").fill(NEW_PIN);
  await card.getByRole("button", { name: "Save it" }).click();
  await expect(page.getByText(/has been logged off/i)).toBeVisible();

  /*
   * The whole reason there is no separate switch-off: changing the PIN IS
   * the revocation, so it has to reach a tablet already open on a counter.
   */
  await tablet.goto("/kitchen");
  await expect(tablet.getByText(/tap the shop's pin/i)).toBeVisible();

  // The old PIN is dead; the new one works.
  await tapPin(tablet, PIN);
  await expect(tablet.getByText(/isn't right/i)).toBeVisible();

  await tapPin(tablet, NEW_PIN);
  await expect(tablet.getByRole("button", { name: "Log off" })).toBeVisible();

  await context.close();
});

/**
 * The back office is the owner's, and the PIN screen is all it offers.
 *
 * Account management used to live here — create a manager, switch one off.
 * The owner is the only person who opens the back office, so that was
 * machinery for a situation that does not exist. This holds the screen to
 * what it is now, so the forms do not quietly come back.
 */
test("the back office offers the PIN and no account management", async ({ page }) => {
  await signInAsOwner(page);
  await page.goto("/admin/people");

  await expect(page.getByRole("heading", { name: "Shops", exact: true })).toBeVisible();
  // Every shop gets a card. Not an exact-text match: the two that still
  // hand customers to DoorDash carry a badge saying so, so their heading
  // is more than just the name.
  for (const shop of ["New Brunswick", "Sayreville", "Paterson"]) {
    await expect(page.getByRole("button", { name: /set a pin|change the pin/i }).first()).toBeVisible();
    await expect(page.getByText(shop).first()).toBeVisible();
  }

  // Nothing here makes, lists or disables an account.
  await expect(page.getByRole("button", { name: /create the manager/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /switch off/i })).toHaveCount(0);
  await expect(page.getByText(who().owner.email)).toHaveCount(0);
});

/**
 * A shop cannot be switched on until it can actually serve.
 *
 * The two refusals matter because both failures look identical from a
 * customer's seat: an order placed and paid for that never becomes food.
 * Without a PIN nobody at the shop can see the ticket; without a Stripe
 * account the money cannot be taken and the order expires unpaid.
 *
 * This is also what makes a calm launch possible — deploy with the shop
 * still handing customers to DoorDash, set the PIN, check everything,
 * and only then flip it on.
 */
test("a shop will not go live without a PIN and a Stripe account", async ({ page }) => {
  const shop = who().shop;
  const shopName = who().shopName;

  // No PIN, and no Stripe key for owner B's shops in this suite.
  await prisma.storeSettings.update({
    where: { storeSlug: shop },
    data: { takesOrdersHere: false, kitchenPinHash: null },
  });

  await signInAsOwner(page);
  await page.goto("/admin/people");

  const card = page.locator("li").filter({ hasText: shopName }).first();
  await expect(card.getByText("hands over to DoorDash")).toBeVisible();

  // The button is there, and refuses to be pressed.
  const go = card.getByRole("button", { name: "Start taking orders here" });
  await expect(go).toBeDisabled();
  await expect(card.getByText(/no kitchen PIN/i)).toBeVisible();

  // Giving it a PIN is not enough on its own — the money still cannot move.
  await givePin(PIN);
  await page.reload();
  const withPin = page.locator("li").filter({ hasText: shopName }).first();
  await expect(withPin.getByRole("button", { name: "Start taking orders here" })).toBeDisabled();
  await expect(withPin.getByText(/no Stripe account/i)).toBeVisible();

  // And it is still handing its customers to DoorDash, untouched.
  const settings = await prisma.storeSettings.findUniqueOrThrow({
    where: { storeSlug: shop },
    select: { takesOrdersHere: true },
  });
  expect(settings.takesOrdersHere).toBe(false);

  // Leave the PIN as the other tests in this file expect to find it.
  await givePin(PIN);
});

/* ------------------------------------------------- the tablet's pulse ---- */

/**
 * The query that runs forever, and the one shortcut taken for it.
 *
 * A shop floor open sixteen hours asks "has the queue changed?" about
 * 5,800 times a day. It used to cost two database operations each — the
 * PIN session lookup, then the queue — which is 346,000 a month per
 * tablet, more than a free database plan allows in total. It is now one
 * statement doing both.
 *
 * Because that shortcut bypasses the usual resolveKitchen gate, the
 * refusals are what matter most here: a token that is not a session, and
 * a session pointed at somebody else's shop.
 */
test("the tablet's pulse answers its own shop, and nobody else's", async ({ page }) => {
  await givePin(PIN);
  await page.goto("/kitchen");
  await tapPin(page, PIN);
  await expect(page.getByRole("button", { name: "Log off" })).toBeVisible();

  // Signed in: a version string it can compare against the last one.
  const mine = await page.request.get("/api/kitchen/pulse");
  expect(mine.status()).toBe(200);
  expect(((await mine.json()) as { v: string }).v).toMatch(/^\d+:\d+$/);

  /*
   * Naming a different shop must not be answered from the cookie. That
   * path deliberately falls through to the full check, which refuses a
   * tablet asking about a shop that is not its own.
   */
  const elsewhere = await page.request.get(
    `/api/kitchen/pulse?shop=${who().shop === "sayreville" ? "paterson" : "sayreville"}`,
  );
  expect(elsewhere.status()).toBe(204);

  // A token that is not a session gets the "stop polling" answer, not an
  // error and not somebody's queue.
  const context = await page.context().browser()!.newContext();
  await context.addCookies([
    { name: "shz_kitchen", value: "not-a-real-session-token", url: "http://127.0.0.1:3100" },
  ]);
  const stranger = await context.request.get("/api/kitchen/pulse");
  expect(stranger.status()).toBe(204);
  await context.close();
});
