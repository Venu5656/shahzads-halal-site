import { PrismaClient } from "@prisma/client";

/**
 * The state the whole suite assumes, stated once instead of inherited.
 *
 * Nearly every test here walks a customer through the basket and the
 * checkout at New Brunswick, which only exists when that shop takes its
 * orders on this site. That used to be true by accident — a migration
 * switched it on, and a developer's database happened to keep it that
 * way.
 *
 * It stopped being true the day the rollout became a switch in the back
 * office, as it should: a deploy must not be the thing that opens a till.
 * The suite broke, and it broke honestly — the basket genuinely is not
 * there for a shop that hands its customers to DoorDash.
 *
 * So the suite says what it needs. Anything a test wants to be different
 * — a shop that is NOT taking orders, which people.spec checks — it sets
 * for itself and is no longer relying on the default being wrong.
 */
export default async function globalSetup() {
  const prisma = new PrismaClient();
  try {
    await prisma.storeSettings.updateMany({
      where: { storeSlug: "new-brunswick" },
      data: { takesOrdersHere: true },
    });
  } finally {
    await prisma.$disconnect();
  }
}
