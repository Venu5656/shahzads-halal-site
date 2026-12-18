-- Orders belong to a shop, settings are per shop, and points have a ledger.
--
-- Written by hand rather than generated, for one reason: the StoreSettings
-- primary key moves from a hardcoded "store" to the shop slug, and the
-- generated version drops the existing row on the way. The three shops inherit
-- the settings that row was holding instead of silently reverting to defaults.

-- CreateEnum
CREATE TYPE "LoyaltyEventKind" AS ENUM ('EARN', 'SPEND', 'CLAWBACK', 'RESTORE', 'ADJUST');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'STAFF';

-- AlterTable: Order
--
-- storeSlug and serviceDay are NOT NULL with no default, deliberately: a
-- default would file an order under the wrong kitchen, and a nullable column
-- would let one through unattributed. Safe to add unconditionally because the
-- table is empty in every environment — checkout has never shipped.
ALTER TABLE "Order" ADD COLUMN     "cancelledByName" TEXT,
ADD COLUMN     "discountCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pointsEarned" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pointsSpent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "refundRequestNote" TEXT,
ADD COLUMN     "refundRequestedAt" TIMESTAMP(3),
ADD COLUMN     "refundRequestedByName" TEXT,
ADD COLUMN     "refundResolvedAt" TIMESTAMP(3),
ADD COLUMN     "refundedByName" TEXT,
ADD COLUMN     "serviceDay" DATE NOT NULL,
ADD COLUMN     "storeSlug" TEXT NOT NULL;

-- AlterTable: User
ALTER TABLE "User" ADD COLUMN     "pointsBalance" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "storeSlug" TEXT;

-- AlterTable: StoreSettings — one row per shop, carrying the old row's values.
ALTER TABLE "StoreSettings" ADD COLUMN "storeSlug" TEXT;

-- The single row becomes New Brunswick: it is the shop this site was written
-- around and the fallback in src/lib/stores.ts, so its settings were in
-- practice New Brunswick's.
UPDATE "StoreSettings" SET "storeSlug" = 'new-brunswick' WHERE "id" = 'store';

-- Anything else that somehow holds a slug-shaped id keeps it.
UPDATE "StoreSettings" SET "storeSlug" = "id" WHERE "storeSlug" IS NULL;

-- The other two shops start from the same settings rather than from defaults,
-- so a tax rate or a pause message already set does not quietly reset on two
-- of three shops.
INSERT INTO "StoreSettings" ("id", "storeSlug", "orderingPaused", "pausedMessage", "hoursOverrides", "taxRatePpm", "updatedAt")
SELECT 'seed-' || s.slug, s.slug, "orderingPaused", "pausedMessage", "hoursOverrides", "taxRatePpm", CURRENT_TIMESTAMP
FROM "StoreSettings", (VALUES ('sayreville'), ('paterson')) AS s(slug)
WHERE "StoreSettings"."storeSlug" = 'new-brunswick'
ON CONFLICT DO NOTHING;

-- If there was no row at all, make all three from the column defaults.
INSERT INTO "StoreSettings" ("id", "storeSlug", "orderingPaused", "hoursOverrides", "taxRatePpm", "updatedAt")
SELECT 'seed-' || slug, slug, false, '{}', 66250, CURRENT_TIMESTAMP
FROM (VALUES ('new-brunswick'), ('sayreville'), ('paterson')) AS s(slug)
WHERE NOT EXISTS (SELECT 1 FROM "StoreSettings" WHERE "storeSlug" = s.slug);

ALTER TABLE "StoreSettings" DROP CONSTRAINT "StoreSettings_pkey",
DROP COLUMN "id",
ALTER COLUMN "storeSlug" SET NOT NULL,
ADD CONSTRAINT "StoreSettings_pkey" PRIMARY KEY ("storeSlug");

-- CreateTable
CREATE TABLE "LoyaltyEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "LoyaltyEventKind" NOT NULL,
    "points" INTEGER NOT NULL,
    "orderId" TEXT,
    "balanceAfter" INTEGER NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoyaltyEvent_userId_createdAt_idx" ON "LoyaltyEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyEvent_orderId_idx" ON "LoyaltyEvent"("orderId");

-- CreateIndex
CREATE INDEX "Order_storeSlug_status_createdAt_idx" ON "Order"("storeSlug", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Order_storeSlug_serviceDay_idx" ON "Order"("storeSlug", "serviceDay");

-- CreateIndex
CREATE INDEX "Order_refundRequestedAt_refundResolvedAt_idx" ON "Order"("refundRequestedAt", "refundResolvedAt");

-- CreateIndex
CREATE INDEX "User_storeSlug_role_idx" ON "User"("storeSlug", "role");

-- AddForeignKey
ALTER TABLE "LoyaltyEvent" ADD CONSTRAINT "LoyaltyEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEvent" ADD CONSTRAINT "LoyaltyEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
