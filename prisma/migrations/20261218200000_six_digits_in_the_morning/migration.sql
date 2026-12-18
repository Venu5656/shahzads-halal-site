-- The shop floor stops being an account.
--
-- It was an email address, a phone number and a shared password for a tablet
-- that has none of those things. What the shop actually does is tap six
-- digits in before opening and tap log off at close, with one PIN per shop
-- that the manager sets — so that is what this builds.
--
-- Changing the PIN is also how a login is revoked, which is why nothing here
-- needs a separate switch.

ALTER TABLE "StoreSettings"
  ADD COLUMN "kitchenPinHash"      TEXT,
  ADD COLUMN "kitchenPinSetAt"     TIMESTAMP(3),
  ADD COLUMN "kitchenPinSetByName" TEXT;

-- A tablet that is signed in for today's trading.
--
-- Keyed on the trading day rather than a clock expiry: the day runs to 3 AM,
-- so a tablet that signed in at 11 PM must not be thrown out at 1 AM in the
-- middle of service, which is exactly what a 24-hour timer would do.
CREATE TABLE "KitchenSession" (
  "id"         TEXT         NOT NULL,
  "storeSlug"  TEXT         NOT NULL,
  "serviceDay" TEXT         NOT NULL,
  "expiresAt"  TIMESTAMP(3) NOT NULL,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "userAgent"  TEXT,
  "ipHash"     TEXT,

  CONSTRAINT "KitchenSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KitchenSession_storeSlug_idx" ON "KitchenSession"("storeSlug");
CREATE INDEX "KitchenSession_expiresAt_idx" ON "KitchenSession"("expiresAt");
