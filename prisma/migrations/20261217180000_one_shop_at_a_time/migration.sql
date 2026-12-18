-- The rollout switch.
--
-- New Brunswick takes its orders here; Sayreville and Paterson keep handing
-- customers to their own delivery ordering page, exactly as all three did
-- before this project. They are switched on one at a time, once the first
-- has been proven on a real Friday night.
--
-- Default false, so a shop added to stores.ts later cannot quietly begin
-- taking money before anybody has decided it should.
ALTER TABLE "StoreSettings"
  ADD COLUMN "takesOrdersHere" BOOLEAN NOT NULL DEFAULT false;

UPDATE "StoreSettings" SET "takesOrdersHere" = true WHERE "storeSlug" = 'new-brunswick';
