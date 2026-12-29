-- The six pots of sauce say "Sauce".
--
-- Same fault as the gyros in 20261225040000, found while auditing the rest of
-- the menu for it, and worse in one specific way.
--
-- A sauce sold by the pot was named for the sauce alone — "White", "Hot",
-- "Green", "Tahini", "BBQ", "Buffalo" — and those are exactly the words the
-- sauce PICKER puts under a dish. The kitchen ticket prints an item as
-- `${quantity}x ${name}` and a chosen option as `  - ${name}`, so an order for
-- a platter and a pot of the same sauce came off the printer like this:
--
--     1x Chicken over Rice
--       - White
--     1x White
--
-- Two lines that differ only by an indent and mean completely different
-- things: put white sauce on this, versus put a sealed pot in the bag. Nearly
-- every dish on a ticket already carries a `- White` or a `- Hot` under it, so
-- the pot had no chance of standing out — it read as one more sauce choice
-- that had lost its dish.
--
-- Only the ITEM is renamed. SAUCES[].name still says "White", because that is
-- the label on the picker and on the homepage, both of which sit under a
-- heading that already says Sauce.
--
-- Guarded on the old name as well as the slug, for the same reason the gyro
-- migration was: the owner can rename a dish from /admin now, and a row he has
-- already changed is not this migration's to overwrite. Re-running it is a
-- no-op. Slugs are untouched — they are in URLs and in blob photo paths.

UPDATE "MenuItem" SET name = 'White Sauce'   WHERE slug = 'dip-white-sauce' AND name = 'White';
UPDATE "MenuItem" SET name = 'Hot Sauce'     WHERE slug = 'dip-hot-sauce'   AND name = 'Hot';
UPDATE "MenuItem" SET name = 'Green Sauce'   WHERE slug = 'dip-green-sauce' AND name = 'Green';
UPDATE "MenuItem" SET name = 'Tahini Sauce'  WHERE slug = 'dip-tahini'      AND name = 'Tahini';
UPDATE "MenuItem" SET name = 'BBQ Sauce'     WHERE slug = 'dip-bbq'         AND name = 'BBQ';
UPDATE "MenuItem" SET name = 'Buffalo Sauce' WHERE slug = 'dip-buffalo'     AND name = 'Buffalo';
