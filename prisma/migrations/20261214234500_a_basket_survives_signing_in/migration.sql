-- A basket is keyed by a cookie, not by an account.
--
-- Most baskets are built before anybody signs in, and the whole point of the
-- account is to convert a walk-in into a known customer. A cart that vanished
-- at the login screen would do the opposite — somebody rebuilding a basket at
-- 2am just leaves.
--
-- `cartKey` is added nullable, backfilled, then tightened. The table is NOT
-- empty: there are existing carts with items in them, and a bare
-- `ADD COLUMN ... NOT NULL` fails on those rows. Seeding the key from the
-- primary key keeps them valid and unique; those baskets belong to signed-in
-- accounts and will be found by userId anyway, so the key only has to exist.

-- DropIndex
DROP INDEX "Cart_userId_key";

-- AlterTable
ALTER TABLE "Cart" ADD COLUMN "cartKey" TEXT;
ALTER TABLE "Cart" ALTER COLUMN "userId" DROP NOT NULL;

-- Backfill: the id is already unique, so it is a safe key for an existing cart.
UPDATE "Cart" SET "cartKey" = 'legacy-' || "id" WHERE "cartKey" IS NULL;

ALTER TABLE "Cart" ALTER COLUMN "cartKey" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Cart_cartKey_key" ON "Cart"("cartKey");

-- CreateIndex
CREATE INDEX "Cart_userId_idx" ON "Cart"("userId");
