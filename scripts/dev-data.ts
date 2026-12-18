/**
 * Local-only test data: a shop login per store, a customer with points, and
 * enough orders to exercise all three domains.
 *
 *   npx tsx scripts/dev-data.ts
 *
 * Written in TypeScript so it imports the real hashPassword and serviceDayOf
 * rather than reimplementing them. An earlier .mjs version duplicated the
 * hashing and got the base64url encoding wrong, which produced logins that
 * looked fine in the database and failed at the login screen.
 *
 * Refuses to run against anything but a local database: inventing orders in
 * production would corrupt every sales figure from the first day.
 */

import { PrismaClient } from "@prisma/client";
import { hashPassword, verifyPassword } from "../src/lib/auth/password";
import { serviceDayDate } from "../src/lib/hours";
import { STORES } from "../src/lib/stores";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.error("Refusing to run: DATABASE_URL is not a local database.");
  process.exit(1);
}

const prisma = new PrismaClient();

/** The kitchen PIN every shop gets locally. Six digits, same as production. */
const KITCHEN_PIN = "481902";
const CUSTOMER_PASSWORD = "customer-dev-password";

async function main() {
  const customerHash = await hashPassword(CUSTOMER_PASSWORD);

  /*
   * --- one kitchen PIN per shop --------------------------------------------
   *
   * The shop floor is not an account. It used to be one shared user per shop
   * with an address, a phone number and a password, for a tablet that has
   * none of those things; it is six digits now, tapped in before opening.
   *
   * The old fixture rows are cleared out so a developer's database does not
   * keep three STAFF logins that no longer open anything.
   */
  const pinHash = await hashPassword(KITCHEN_PIN);
  for (const shop of STORES) {
    await prisma.storeSettings.upsert({
      where: { storeSlug: shop.slug },
      update: { kitchenPinHash: pinHash, kitchenPinSetAt: new Date(), kitchenPinSetByName: "dev-data" },
      create: {
        storeSlug: shop.slug,
        takesOrdersHere: shop.slug === "new-brunswick",
        kitchenPinHash: pinHash,
        kitchenPinSetAt: new Date(),
        kitchenPinSetByName: "dev-data",
      },
    });
  }

  await prisma.user.deleteMany({
    where: { role: "STAFF", email: { endsWith: "@example.test" } },
  });

  // --- a customer with points to spend --------------------------------------
  const customer = await prisma.user.upsert({
    where: { email: "regular@example.test" },
    update: { pointsBalance: 200, passwordHash: customerHash },
    create: {
      email: "regular@example.test",
      name: "Imran K",
      phone: "+17325550200",
      passwordHash: customerHash,
      role: "CUSTOMER",
      emailVerifiedAt: new Date(),
      pointsBalance: 200,
    },
  });

  // --- tickets --------------------------------------------------------------
  // Priced dishes only: basePriceCents is nullable, and an unpriced dish
  // cannot be put on an order line that needs a number.
  const found = await prisma.menuItem.findMany({
    where: { isActive: true, basePriceCents: { not: null } },
    take: 6,
    select: { id: true, name: true, basePriceCents: true },
  });
  const dishes = found.filter(
    (d): d is { id: string; name: string; basePriceCents: number } => d.basePriceCents !== null,
  );
  if (dishes.length === 0) throw new Error("No priced menu items — run `npm run db:seed` first.");

  const serviceDay = serviceDayDate();

  type Plan = {
    shop: string;
    status: "PAID" | "CONFIRMED" | "READY" | "CANCELLED";
    n: number;
    discount: number;
    note?: string | null;
    /** Leaves a flag on the manager's refund queue. */
    flag?: { by: string; note: string; cancelled?: boolean };
  };

  const plans: Plan[] = [
    { shop: "new-brunswick", status: "PAID", n: 2, discount: 0, note: "Extra hot sauce please" },
    { shop: "new-brunswick", status: "CONFIRMED", n: 1, discount: 0 },
    { shop: "new-brunswick", status: "READY", n: 3, discount: 1000 },
    { shop: "paterson", status: "PAID", n: 1, discount: 0, note: "No onions" },
    { shop: "sayreville", status: "CONFIRMED", n: 2, discount: 0 },
    // One of each kind of refund flag, so the manager queue has both to show.
    {
      shop: "new-brunswick",
      status: "CANCELLED",
      n: 2,
      discount: 0,
      flag: { by: "Bilal", note: "Out of stock — cancelled by the shop. Refund owed in full.", cancelled: true },
    },
    {
      shop: "paterson",
      status: "READY",
      n: 1,
      discount: 0,
      flag: { by: "Sana", note: "Says the order was cold and wants money back. Told her you'd call." },
    },
  ];

  let made = 0;
  for (const [i, plan] of plans.entries()) {
    const number = `SH-DEV${String(i + 1).padStart(2, "0")}`;
    if (await prisma.order.findUnique({ where: { orderNumber: number } })) continue;

    const chosen = dishes.slice(0, plan.n);
    const subtotal = chosen.reduce((s, d) => s + d.basePriceCents, 0);
    const taxable = Math.max(0, subtotal - plan.discount);
    const tax = Math.round((taxable * 66_250) / 1_000_000);

    await prisma.order.create({
      data: {
        orderNumber: number,
        userId: customer.id,
        storeSlug: plan.shop,
        serviceDay,
        status: plan.status,
        subtotalCents: subtotal,
        discountCents: plan.discount,
        taxCents: tax,
        totalCents: taxable + tax,
        pointsSpent: plan.discount / 10,
        pointsEarned: Math.floor(taxable / 100),
        customerNameSnapshot: customer.name,
        customerPhoneSnapshot: customer.phone,
        customerNote: plan.note ?? null,
        paidAt: new Date(),
        confirmedAt: plan.status === "PAID" ? null : new Date(Date.now() - 8 * 60_000),
        readyAt: plan.status === "READY" ? new Date(Date.now() - 2 * 60_000) : null,
        cancelledAt: plan.status === "CANCELLED" ? new Date(Date.now() - 4 * 60_000) : null,
        cancelledByName: plan.flag?.cancelled ? plan.flag.by : null,
        refundRequestedAt: plan.flag ? new Date(Date.now() - 3 * 60_000) : null,
        refundRequestedByName: plan.flag?.by ?? null,
        refundRequestNote: plan.flag?.note ?? null,
        items: {
          create: chosen.map((d) => ({
            menuItemId: d.id,
            nameSnapshot: d.name,
            unitPriceCents: d.basePriceCents,
            quantity: 1,
            lineTotalCents: d.basePriceCents,
            selectedOptions: [{ groupName: "Sauce", optionName: "White sauce", priceCents: 0 }],
          })),
        },
      },
    });
    made += 1;
  }

  const flags = await prisma.order.count({
    where: { refundRequestedAt: { not: null }, refundResolvedAt: null },
  });

  console.log("\n  Kitchen PIN for every shop: " + KITCHEN_PIN);
  console.log("    Tap it in at /kitchen — there is no shop account to log in as.");
  console.log("\n  Customer login — password: " + CUSTOMER_PASSWORD);
  console.log("    regular@example.test   (200 points)");
  console.log(`\n  orders created this run: ${made}`);
  console.log(`  refund flags waiting for the manager: ${flags}`);

  /*
   * Check the logins this script just wrote can actually sign in.
   *
   * Not paranoia. An earlier version of this script hashed passwords itself and
   * got the base64url encoding wrong — the rows looked perfectly fine in the
   * database and every login failed at the screen. Verifying here costs a
   * second and turns that into an error nobody has to debug.
   */
  const checks: [string, string][] = [
    ["regular@example.test", CUSTOMER_PASSWORD],
  ];

  let bad = 0;
  for (const [email, password] of checks) {
    const row = await prisma.user.findUnique({
      where: { email },
      select: { passwordHash: true, emailVerifiedAt: true },
    });
    const signsIn = row?.passwordHash ? await verifyPassword(password, row.passwordHash) : false;
    // An unverified address cannot log in either, so it counts as broken here.
    if (!signsIn || !row?.emailVerifiedAt) {
      console.error(`  BROKEN LOGIN: ${email}${signsIn ? " (email not verified)" : ""}`);
      bad += 1;
    }
  }

  // The PIN carries exactly the risk this block was written for: a hash
  // that looks fine in the database and fails at the keypad.
  for (const shop of STORES) {
    const row = await prisma.storeSettings.findUnique({
      where: { storeSlug: shop.slug },
      select: { kitchenPinHash: true },
    });
    const works = row?.kitchenPinHash ? await verifyPassword(KITCHEN_PIN, row.kitchenPinHash) : false;
    if (!works) {
      console.error(`  BROKEN KITCHEN PIN: ${shop.name}`);
      bad += 1;
    }
  }

  if (bad > 0) throw new Error(`${bad} login(s) or PIN(s) would not work.`);
  console.log(`  ${checks.length} login(s) and ${STORES.length} kitchen PINs verified\n`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
