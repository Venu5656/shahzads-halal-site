-- Give the half-named dishes their ending back.
--
-- Nine of the eleven platters and seven of the nine gyros were named for
-- their meat alone: the Gyros section listed "Chicken", "Lamb", "Mix
-- Chapli". That reads fine on a printed board, where the heading is a
-- hand's width above the item and never leaves the page. It does not read
-- on a phone, where a card can arrive on its own through search, a shared
-- link, a cart line, an order confirmation or a kitchen ticket — all of
-- which show the name with no section above it. "Mix Chapli" on a ticket
-- does not say which of the two Mix Chaplis it is.
--
-- The endings are not invented. Every platter here already describes
-- itself as served over rice, and the four platters that were named in
-- full already said "over Rice" — so this makes nine of eleven agree
-- rather than introducing a new word. Shrimp Platter and Salad Platter
-- keep "Platter": the salad is not over rice, and both read complete.
--
-- Each UPDATE is guarded on the old name rather than being a blind write
-- by slug. The manager can edit names from the admin screen now, so a row
-- that no longer holds the name below has been deliberately changed by
-- somebody and is not this migration's to overwrite. That also makes the
-- file safe to re-run against a database that already has it.
--
-- Slugs are untouched, so every /menu/<slug> URL, QR code and shared link
-- still resolves. Past orders are unaffected for a different reason:
-- OrderItem carries nameSnapshot, so a receipt or ticket printed last week
-- goes on saying what it said when it printed.

-- ----------------------------------------------------------------- gyros
UPDATE "MenuItem" SET name = 'Chicken Gyro'
  WHERE slug = 'chicken-gyro' AND name = 'Chicken';
UPDATE "MenuItem" SET name = 'Lamb Gyro'
  WHERE slug = 'lamb-gyro' AND name = 'Lamb';
UPDATE "MenuItem" SET name = 'Chicken & Lamb Gyro'
  WHERE slug = 'combo-gyro' AND name = 'Chicken & Lamb';
UPDATE "MenuItem" SET name = 'Kofta Kabab Gyro'
  WHERE slug = 'kofta-kabab-gyro' AND name = 'Kofta Kabab';
UPDATE "MenuItem" SET name = 'Chicken Chapli Gyro'
  WHERE slug = 'chicken-chapli-gyro' AND name = 'Chicken Chapli';
UPDATE "MenuItem" SET name = 'Mix Chapli Gyro'
  WHERE slug = 'mix-chapli-gyro' AND name = 'Mix Chapli';
UPDATE "MenuItem" SET name = 'Beef Chapli Gyro'
  WHERE slug = 'beef-chapli-gyro' AND name = 'Beef Chapli';

-- -------------------------------------------------------------- platters
UPDATE "MenuItem" SET name = 'Chicken Kofta Kabab over Rice'
  WHERE slug = 'chicken-kofta-kabab-over-rice' AND name = 'Chicken Kofta Kabab';
UPDATE "MenuItem" SET name = 'Chicken Chapli Kabab over Rice'
  WHERE slug = 'chicken-chapli-kabab' AND name = 'Chicken Chapli Kabab';
UPDATE "MenuItem" SET name = 'Beef Chapli Kabab over Rice'
  WHERE slug = 'beef-chapli-kabab-rice' AND name = 'Beef Chapli Kabab';
UPDATE "MenuItem" SET name = 'Lamb & Chicken Mix over Rice'
  WHERE slug = 'mix-platter' AND name = 'Lamb & Chicken Mix';
UPDATE "MenuItem" SET name = 'Chapli Kabab Mix over Rice'
  WHERE slug = 'chapli-kabab-mix' AND name = 'Chapli Kabab Mix';
