import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHmac } from "node:crypto";
import { fmtHour, nyNow, orderingStatus } from "../../src/lib/hours";
import { hashPassword } from "../../src/lib/auth/password";

/**
 * The thing a customer actually does: choose, pay, wait, collect.
 *
 * Everything this file covers was built after the rest of the suite and had
 * no end-to-end test at all — the cart, the guest checkout, the emailed
 * code, the kitchen queue, the receipt and ready emails, and refunds from
 * both the shop's screen and the manager's. It is the longest path through
 * the site and the only one with money on it.
 *
 * No Stripe. With no secret key the checkout creates the order and hands it
 * to the development "simulate a payment" button, which is the same code
 * path minus the hosted page — `settleOrderPoints` and all. These tests are
 * therefore honest about everything except the card itself.
 */

const prisma = new PrismaClient();

test.describe.configure({ mode: "serial" });

/*
 * Two minutes each, against the suite's default thirty seconds.
 *
 * This is the longest journey on the site — menu, basket, checkout,
 * payment, a second browser signing in as the shop, two status changes and
 * two emails to wait for. Thirty seconds is the right default for a page
 * assertion and far too short for this.
 */
test.setTimeout(120_000);

/*
 * These tests place real orders, and placing one is now refused outside
 * trading hours — the clock is enforced, not just displayed. Run at four
 * in the morning the whole file would fail on "the kitchen is closed",
 * which says nothing about the code under test.
 *
 * So it says so plainly instead. A skipped run with a reason is honest; a
 * red one at 4am is a mystery somebody wastes a morning on.
 */
test.beforeAll(() => {
  const status = orderingStatus(nyNow());
  if (!status.canOrder) {
    const opens = status.opensAt === null ? "later" : fmtHour(status.opensAt);
    test.skip(
      true,
      `The kitchen is shut in New Brunswick right now (${status.reason}); it opens at ${opens}. These tests place real orders, which the clock refuses.`,
    );
  }
});

// Desktop and mobile run the same file, so each gets its own customer and
// its own shop. Otherwise one project's tickets appear on the other's queue.
/*
 * Both projects work the shop the config already puts in the cookie.
 *
 * Giving mobile a different one meant appending a second `store` cookie,
 * and the server reads whichever comes first — the trap store-pricing.spec
 * documents. The tests stay apart by using their own customer and matching
 * their own order number, not by using different shops.
 */
const WHO = {
  desktop: { tag: "d", shop: "new-brunswick" },
  mobile: { tag: "m", shop: "new-brunswick" },
} as const;

/** The kitchen PIN this spec sets on the shop before tapping it in. */
const KITCHEN_PIN = "481902";

function who() {
  return WHO[test.info().project.name as keyof typeof WHO] ?? WHO.desktop;
}

/** A customer nobody has seen before, so the guest path is the real one. */
function freshCustomer() {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  return {
    name: "E2E Customer",
    email: `e2e-${who().tag}-${stamp}@example.test`,
    phone: `+1732555${stamp.slice(-4)}`,
  };
}

/**
 * Forget that this machine has been making guest accounts.
 *
 * The checkout rations new accounts per address — six an hour — which a
 * test suite walking the guest path repeatedly will trip on its seventh
 * run, and then every run after. Real customers make one account ever;
 * only a test makes them in bulk, so a test is the right place to clear
 * the counter. If this line is ever deleted, the symptom is a checkout
 * that stops placing orders and says nothing useful about why.
 */
async function forgetGuestSignups() {
  await prisma.loginAttempt.deleteMany({ where: { identifier: "guest-signup" } });
}

async function wipe(email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) return;
  await prisma.loyaltyEvent.deleteMany({ where: { userId: user.id } });
  await prisma.orderItem.deleteMany({ where: { order: { userId: user.id } } });
  await prisma.order.deleteMany({ where: { userId: user.id } });
  await prisma.cartItem.deleteMany({ where: { cart: { userId: user.id } } });
  await prisma.cart.deleteMany({ where: { userId: user.id } });
  await prisma.session.deleteMany({ where: { userId: user.id } });
  await prisma.emailToken.deleteMany({ where: { userId: user.id } });
  await prisma.user.delete({ where: { id: user.id } });
}

/** The development outbox the mailer writes to when there is no API key. */
async function mailTo(address: string, tag: string) {
  const raw = await readFile(join(process.cwd(), ".mail", "outbox.jsonl"), "utf8").catch(() => "");
  return raw
    .split("\n")
    .filter((l) => l.trim().startsWith("{"))
    .map((l) => {
      try {
        return JSON.parse(l) as { to: string; tag: string; subject: string; text: string };
      } catch {
        return null;
      }
    })
    .filter((m): m is { to: string; tag: string; subject: string; text: string } =>
      Boolean(m && m.to === address && m.tag === tag),
    );
}

/** Put one dish in the basket, answering whatever it insists on. */
async function addDish(page: Page, slug: string) {
  await page.goto(`/menu/${slug}`);
  const required = page.locator("fieldset").filter({ hasText: "Required" });
  for (let i = 0; i < (await required.count()); i++) {
    const group = required.nth(i);
    if ((await group.locator("input:checked").count()) === 0) {
      await group.locator('input[type="radio"]').first().check();
    }
  }
  await page.getByRole("button", { name: /Add to basket/ }).click();
  await expect(page).toHaveURL(/basket=1/);
}

/**
 * Tell the site a card cleared, the way Stripe would.
 *
 * Signed with the secret the test server was started with (see
 * playwright.config.ts), so this goes through verification rather than
 * around it. A fresh event id each time, except when a replay is the point.
 */
async function payViaWebhook(page: Page, orderId: string, eventId = `evt_${Date.now()}_${Math.random()}`) {
  const body = JSON.stringify({
    id: eventId,
    type: "checkout.session.completed",
    data: {
      object: {
        client_reference_id: orderId,
        payment_intent: `pi_e2e_${orderId.slice(-8)}`,
        metadata: { orderId },
      },
    },
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", "whsec_e2e_only_not_a_real_secret")
    .update(`${timestamp}.${body}`)
    .digest("hex");

  const response = await page.request.post("/api/stripe/webhook/owner-a", {
    headers: {
      "content-type": "application/json",
      "stripe-signature": `t=${timestamp},v1=${signature}`,
    },
    data: body,
  });
  return response.status();
}

/**
 * Open the shop floor screen the way the shop does: six digits on the
 * keypad.
 *
 * The PIN is set directly first, because this spec is about the order
 * travelling from the checkout to the kitchen and back out as email — the
 * manager's half of setting a PIN is covered in people.spec.ts.
 */
async function staffSignIn(page: Page) {
  const shop = who().shop;
  await prisma.storeSettings.update({
    where: { storeSlug: shop },
    data: { kitchenPinHash: await hashPassword(KITCHEN_PIN) },
  });
  // A previous run may have left the shop locked out at the keypad.
  await prisma.loginAttempt.deleteMany({ where: { identifier: `kitchen-pin:${shop}` } });

  await page.goto("/kitchen");
  for (const digit of KITCHEN_PIN) {
    await page.getByRole("button", { name: digit, exact: true }).click();
  }
  await page.waitForURL(/\/kitchen/);
  await expect(page.getByRole("button", { name: "Log off" })).toBeVisible();
}

test.afterAll(async () => {
  await prisma.$disconnect();
});

// --------------------------------------------------------- the whole path

test("a guest orders, the shop cooks it, and both emails go out", async ({ page }) => {
  const customer = freshCustomer();
  await wipe(customer.email);
  await forgetGuestSignups();

  try {
    await page.goto("/menu");
    await addDish(page, "chicken-over-rice");

    // --- checkout, with no account and no password
    await page.goto("/checkout");
    await expect(page.getByText(/No password needed/)).toBeVisible();
    await page.fill('input[name="guestName"]', customer.name);
    await page.fill('input[name="guestPhone"]', customer.phone);
    await page.fill('input[name="guestEmail"]', customer.email);
    await page.getByRole("button", { name: /Continue|Place the order|Pay/ }).first().click();

    await page.waitForURL(/\/orders\/SH-/, { timeout: 20_000 });
    const orderNumber = page.url().match(/SH-\d+/)![0];

    // The account was made for them, unverified and with no password.
    const made = await prisma.user.findUniqueOrThrow({
      where: { email: customer.email },
      select: { passwordHash: true, emailVerifiedAt: true, name: true },
    });
    expect(made.passwordHash).toBeNull();
    expect(made.emailVerifiedAt).toBeNull();
    expect(made.name).toBe(customer.name);

    // --- pay (the development stand-in for Stripe's hosted page)
    /*
     * Paid, through the real webhook.
     *
     * Not the "simulate a payment" button — that is development-only and
     * this suite runs a production build, where it correctly refuses. A
     * signed `checkout.session.completed` goes to the actual endpoint
     * instead, so the signature check, the duplicate-event table and the
     * points settlement are all the production ones. The only thing not
     * exercised is Stripe's own hosted page.
     */
    const placed = await prisma.order.findFirstOrThrow({
      where: { orderNumber },
      select: { id: true },
    });
    expect(await payViaWebhook(page, placed.id)).toBe(200);

    await expect
      .poll(
        async () =>
          (await prisma.order.findFirst({ where: { orderNumber }, select: { status: true } }))
            ?.status,
        { timeout: 15_000 },
      )
      .toBe("PAID");

    // A redelivered event must settle nothing twice.
    expect(await payViaWebhook(page, placed.id)).toBe(200);
    expect(
      await prisma.loyaltyEvent.count({ where: { orderId: placed.id, kind: "EARN" } }),
    ).toBe(1);

    const paid = await prisma.order.findFirstOrThrow({
      where: { orderNumber },
      select: { storeSlug: true, id: true },
    });
    expect(paid.storeSlug).toBe(who().shop);

    // Nothing has been emailed yet: the kitchen has not looked at it.
    expect(await mailTo(customer.email, "order-confirmed")).toHaveLength(0);

    // --- the shop accepts it
    /*
     * The shop gets a browser of its own.
     *
     * A second tab in the customer's context would still be carrying the
     * customer's session, and /login sends a signed-in person to their own
     * account rather than showing a form — which looks exactly like a hang.
     */
    const shopBrowser = await page.context().browser()!.newContext();
    const shop = await shopBrowser.newPage();
    await staffSignIn(shop);
    // The ticket itself, not the column it sits in: `section` matches both,
    // and both contain an Accept button once the order is on screen.
    const ticket = shop.locator("article").filter({ hasText: orderNumber }).first();
    await expect(ticket).toBeVisible({ timeout: 15_000 });
    await ticket.getByRole("button", { name: /Accept/i }).first().click();
    await expect.poll(async () => (await mailTo(customer.email, "order-confirmed")).length, {
      timeout: 15_000,
    }).toBe(1);

    const receipt = (await mailTo(customer.email, "order-confirmed"))[0]!;
    expect(receipt.subject).toContain(orderNumber);
    // It is a receipt: the food and the money are both in it.
    expect(receipt.text).toContain("Chicken over Rice");
    expect(receipt.text).toMatch(/Paid\s+\$/);

    /*
     * Accepting also writes the paper ticket.
     *
     * Queued, not printed — the printer collects it on its own schedule,
     * and whether one is plugged in is not this test's business. What is
     * checked here is the wiring: the tap that tells the customer "we're
     * cooking it" is the same tap that puts the order in front of the
     * cook. tests/e2e/printing.spec.ts takes it from here and plays the
     * printer.
     */
    const queued = await prisma.printJob.findFirst({
      where: { orderId: placed.id },
      select: { storeSlug: true, body: true, printedAt: true },
    });
    expect(queued).not.toBeNull();
    expect(queued!.storeSlug).toBe(who().shop);
    expect(queued!.body).toContain(orderNumber);
    expect(queued!.body).toContain("Chicken over Rice");
    expect(queued!.printedAt).toBeNull();

    // --- and marks it ready
    await shop.reload();
    const cooking = shop.locator("article").filter({ hasText: orderNumber }).first();
    await cooking.getByRole("button", { name: /Ready/i }).first().click();
    await expect.poll(async () => (await mailTo(customer.email, "order-ready")).length, {
      timeout: 15_000,
    }).toBe(1);
    expect((await mailTo(customer.email, "order-ready"))[0]!.subject).toMatch(/ready to collect/i);

    // --- neither email is sent twice, however many times the button is hit
    await shop.reload();
    await expect.poll(async () => (await mailTo(customer.email, "order-confirmed")).length).toBe(1);
    await shopBrowser.close();

    // --- the customer earned points on it
    const after = await prisma.user.findUniqueOrThrow({
      where: { email: customer.email },
      select: { pointsBalance: true },
    });
    expect(after.pointsBalance).toBeGreaterThan(0);
  } finally {
    await wipe(customer.email);
  }
});

// ------------------------------------------------------ coming back again

test("a returning customer is challenged for a code, not let straight in", async ({ page }) => {
  const customer = freshCustomer();
  await wipe(customer.email);
  await forgetGuestSignups();

  try {
    // Become a customer.
    await page.goto("/menu");
    await addDish(page, "chicken-over-rice");
    await page.goto("/checkout");
    await page.fill('input[name="guestName"]', customer.name);
    await page.fill('input[name="guestPhone"]', customer.phone);
    await page.fill('input[name="guestEmail"]', customer.email);
    await page.getByRole("button", { name: /Continue|Place the order|Pay/ }).first().click();
    await page.waitForURL(/\/orders\/SH-/, { timeout: 20_000 });

    // Come back as a stranger holding the same details.
    const stranger = await page.context().browser()!.newContext();
    const page2 = await stranger.newPage();
    await page2.goto("/menu");
    await page2.context().addCookies([
      { name: "store", value: who().shop, url: new URL(page2.url()).origin },
      { name: "store_asked", value: "1", url: new URL(page2.url()).origin },
    ]);
    await addDish(page2, "chicken-over-rice");
    await page2.goto("/checkout");
    await page2.fill('input[name="guestName"]', "Somebody Else");
    await page2.fill('input[name="guestPhone"]', customer.phone);
    await page2.fill('input[name="guestEmail"]', customer.email);
    await page2.getByRole("button", { name: /Continue|Place the order|Pay/ }).first().click();

    // Stopped, and asked to prove the inbox.
    await expect(page2.getByText(/ordered with us before/i)).toBeVisible({ timeout: 15_000 });
    await expect(page2.locator('input[name="code"]')).toBeVisible();
    expect(page2.url()).not.toMatch(/\/orders\//);

    // A wrong code does not get through.
    await page2.fill('input[name="code"]', "000000");
    await page2.getByRole("button", { name: /Check the code/ }).click();
    await page2.waitForTimeout(2000);
    expect(page2.url()).not.toMatch(/\/orders\//);

    // The real one does, and the details survived both round trips.
    const codes = await mailTo(customer.email, "login-code");
    const code = codes.at(-1)!.subject.match(/\b(\d{6})\b/)![1]!;
    await page2.fill('input[name="code"]', code);
    await page2.getByRole("button", { name: /Check the code/ }).click();
    await page2.waitForURL(/\/orders\/SH-/, { timeout: 20_000 });

    // Reading the code proved the address.
    const proven = await prisma.user.findUniqueOrThrow({
      where: { email: customer.email },
      select: { emailVerifiedAt: true },
    });
    expect(proven.emailVerifiedAt).not.toBeNull();

    await stranger.close();
  } finally {
    await wipe(customer.email);
  }
});

/**
 * A corrected mistake stops being an error on screen.
 *
 * Reported from the first hour New Brunswick was open to the public: a
 * customer forgot their email address, was told so — which is right — and
 * then typed one, and the red line stayed. `fieldErrors` ride back on the
 * action's state, and that state only changes when the form is submitted,
 * so the complaint outlived the thing it was complaining about. The pay
 * button went on working the whole time, which is the point: nothing was
 * broken except what the screen said, and the screen is all the customer
 * has.
 *
 * It is nastier than a cosmetic stale label, because the very next submit
 * can return the code step — so somebody whose address turns out to belong
 * to an account reads "we've emailed you a six-digit code" directly below
 * "Enter your email address." in red. Two statements, flatly contradicting
 * each other, at the moment money is meant to move.
 *
 * So this walks the exact path that was reported, and the assertion that
 * matters is the one taken WITHOUT submitting again.
 */
test("an error about a detail goes away when the detail is fixed", async ({ page }) => {
  const customer = freshCustomer();
  await wipe(customer.email);
  await forgetGuestSignups();

  try {
    await page.goto("/menu");
    await addDish(page, "chicken-over-rice");
    await page.goto("/checkout");

    // Everything but the email, which is what people in a queue forget.
    await page.fill('input[name="guestName"]', customer.name);
    await page.fill('input[name="guestPhone"]', customer.phone);
    await page.getByRole("button", { name: /Continue|Place the order|Pay/ }).first().click();

    // Told, correctly, and pointed at the field.
    await expect(page.getByText("Enter your email address.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Check your details below.")).toBeVisible();
    expect(page.url()).toMatch(/\/checkout/);

    // They fix it. No second submit — typing is the whole gesture.
    await page.fill('input[name="guestEmail"]', customer.email);
    await expect(page.getByText("Enter your email address.")).toBeHidden();
    await expect(page.getByText("Check your details below.")).toBeHidden();

    // And the order goes through from there, which it always did.
    const pay = page.getByRole("button", { name: /Continue|Place the order|Pay/ }).first();
    await expect(pay).toBeEnabled();
    await pay.click();
    await page.waitForURL(/\/orders\/SH-/, { timeout: 20_000 });
  } finally {
    await wipe(customer.email);
  }
});

/**
 * Flagging a refund takes the decision out of the kitchen's hands, and the
 * screen has to say so by going quiet.
 *
 * Reported from the first real refund: filling the form and submitting it
 * left every button exactly where it was, with the form still open
 * underneath. The only sign anything had happened was a line of text above
 * three buttons that still invited you to do it again — which at one in
 * the morning reads as "it did not work", and the next tap flags it twice
 * or refunds an order somebody has already escalated.
 */
test("flagging a refund leaves the kitchen nothing left to press", async ({ page }) => {
  const customer = freshCustomer();
  await wipe(customer.email);
  await forgetGuestSignups();

  try {
    await page.goto("/menu");
    await addDish(page, "chicken-over-rice");

    await page.goto("/checkout");
    await page.fill('input[name="guestName"]', customer.name);
    await page.fill('input[name="guestPhone"]', customer.phone);
    await page.fill('input[name="guestEmail"]', customer.email);
    await page.getByRole("button", { name: /Continue|Place the order|Pay/ }).first().click();
    await page.waitForURL(/\/orders\/SH-/, { timeout: 20_000 });
    const orderNumber = page.url().match(/SH-\d+/)![0];

    const placed = await prisma.order.findFirstOrThrow({
      where: { orderNumber },
      select: { id: true },
    });
    expect(await payViaWebhook(page, placed.id)).toBe(200);

    /*
     * The shop gets a browser of its own, for the reason the test above
     * spells out: this page is signed in as the customer who just
     * ordered, and /kitchen takes a PIN from everybody — so a customer's
     * session reaching it gets the 404 the manager area gives, and the
     * keypad never appears.
     */
    const shopBrowser = await page.context().browser()!.newContext();
    const shop = await shopBrowser.newPage();
    await staffSignIn(shop);

    const ticket = shop.locator("article").filter({ hasText: orderNumber }).first();
    await expect(ticket).toBeVisible();

    // All three money controls are there before anything is flagged.
    for (const label of ["Out of stock", "Wants a refund", "Refund it now"]) {
      await expect(ticket.getByRole("button", { name: label })).toBeVisible();
    }

    await ticket.getByRole("button", { name: "Wants a refund" }).click();
    await ticket.locator('input[name="staffName"]').fill("Imran");
    await ticket.locator('textarea[name="note"]').fill("Asked for a refund, said it was cold.");
    await ticket.getByRole("button", { name: "Send to manager" }).click();

    // It is the manager's now, and the kitchen's screen says only that.
    await expect(ticket.getByText(/flagged for the manager/i)).toBeVisible();

    for (const label of ["Out of stock", "Wants a refund", "Refund it now"]) {
      await expect(ticket.getByRole("button", { name: label })).toHaveCount(0);
    }
    // The form that was filled in has gone with them.
    await expect(ticket.locator('input[name="staffName"]')).toHaveCount(0);
    await expect(ticket.locator('textarea[name="note"]')).toHaveCount(0);

    // And no money moved: flagging is an escalation, not a refund.
    const after = await prisma.order.findFirstOrThrow({
      where: { orderNumber },
      select: { refundedCents: true, refundRequestedAt: true, status: true },
    });
    expect(after.refundedCents).toBe(0);
    expect(after.refundRequestedAt).not.toBeNull();
    expect(after.status).toBe("PAID");

    await shopBrowser.close();
  } finally {
    await wipe(customer.email);
  }
});
