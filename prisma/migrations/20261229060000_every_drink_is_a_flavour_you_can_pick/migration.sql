-- The fridge, as something a customer can actually choose from.
--
-- Two problems, one shape.
--
-- Soda listed four flavours and the shop stocks ten. The six missing ones
-- had no way onto the menu at all, and a card each would have made Beverages
-- the largest section on a fifty-six item menu — $1.99 cans carrying the same
-- weight on the page as a $13.99 platter. Nobody browses drinks; by the time
-- somebody is in this section they have decided they want one and are only
-- picking a brand. So it stays one card, with a longer picker.
--
-- Snapple was worse: no choice at all. Its description read "Whatever flavour
-- the fridge is holding", and the ticket printed `1x Snapple` with nothing
-- under it, so the customer did not choose and the runner guessed. That is the
-- same fault as `1x Mix Chapli`, hiding in a drink instead of a dish.
--
-- Every drink here is $1.99 (Snapple $2.99), including the glass Mexican Coke
-- and the 8.4oz Palestina, so no option carries a surcharge. priceCents is per
-- option if that ever stops being true.
--
-- ids are written out rather than generated because cuid() is Prisma's, not
-- the database's. They are stable and prefixed so a later `db:seed` upsert —
-- which matches on slug — finds these rows instead of making second copies.
-- Every statement is ON CONFLICT DO NOTHING or guarded, so a re-run is a no-op.
--
-- `now() AT TIME ZONE 'UTC'` for updatedAt, not bare now(): the column is
-- `timestamp without time zone` and Prisma reads it as UTC, so a timestamptz
-- would be silently shifted by whatever timezone the server happens to be set
-- to. See the note in src/lib/orders/pulse.ts.

-- ------------------------------------------------- six more cans of soda
INSERT INTO "Option" ("id", "optionGroupId", "name", "slug", "priceCents", "sortOrder", "updatedAt")
SELECT v.id, g."id", v.name, v.slug, 0, v.sort, (now() AT TIME ZONE 'UTC')
FROM "OptionGroup" g
CROSS JOIN (VALUES
  ('opt_soda_dr_pepper',    'Dr Pepper',             'dr-pepper',            4),
  ('opt_soda_sunkist',      'Sunkist Orange',        'sunkist-orange',       5),
  ('opt_soda_cc_pineapple', 'C&C Pineapple',         'cc-pineapple',         6),
  ('opt_soda_brisk_lemon',  'Brisk Lemon Iced Tea',  'brisk-lemon-iced-tea', 7),
  ('opt_soda_palestina',    'Palestina Cola',        'palestina-cola',       8),
  -- Named for the glass on purpose: it is the one drink a runner has to
  -- reach somewhere different for, and the ticket is where they learn that.
  ('opt_soda_mexican_coke', 'Mexican Coke (Glass)',  'mexican-coke',         9)
) AS v(id, name, slug, sort)
WHERE g."slug" = 'soda-flavour'
ON CONFLICT ("optionGroupId", "slug") DO NOTHING;

-- ------------------------------------------------------ snapple can be picked
INSERT INTO "OptionGroup" ("id", "name", "slug", "minSelect", "maxSelect", "sortOrder", "updatedAt")
VALUES ('grp_snapple_flavour', 'Which one', 'snapple-flavour', 1, 1, 0, (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "Option" ("id", "optionGroupId", "name", "slug", "priceCents", "sortOrder", "updatedAt")
SELECT v.id, g."id", v.name, v.slug, 0, v.sort, (now() AT TIME ZONE 'UTC')
FROM "OptionGroup" g
CROSS JOIN (VALUES
  ('opt_snap_lemon',      'Lemon Tea',       'lemon-tea',       0),
  ('opt_snap_peach',      'Peach Tea',       'peach-tea',       1),
  ('opt_snap_raspberry',  'Raspberry Tea',   'raspberry-tea',   2),
  ('opt_snap_mango',      'Mango Madness',   'mango-madness',   3),
  ('opt_snap_kiwi',       'Kiwi Strawberry', 'kiwi-strawberry', 4),
  ('opt_snap_orangeade',  'Orangeade',       'orangeade',       5),
  ('opt_snap_apple',      'Snapple Apple',   'snapple-apple',   6)
) AS v(id, name, slug, sort)
WHERE g."slug" = 'snapple-flavour'
ON CONFLICT ("optionGroupId", "slug") DO NOTHING;

INSERT INTO "MenuItemOptionGroup" ("menuItemId", "optionGroupId", "sortOrder")
SELECT i."id", g."id", 0
FROM "MenuItem" i, "OptionGroup" g
WHERE i."slug" = 'snapple' AND g."slug" = 'snapple-flavour'
ON CONFLICT ("menuItemId", "optionGroupId") DO NOTHING;

-- -------------------------------------------------------------- the copy
-- Guarded on the old text, so a description the owner has since rewritten
-- from /admin is not overwritten and a re-run changes nothing.
UPDATE "MenuItem"
SET "description" = 'Coke, Dr Pepper, Sprite, Sunkist and more — pick one.'
WHERE "slug" = 'soda' AND "description" = 'Coke, Diet Coke, Sprite or Ginger Ale.';

UPDATE "MenuItem"
SET "description" = 'Real brewed tea and real juice. Seven flavours.'
WHERE "slug" = 'snapple' AND "description" = 'Whatever flavour the fridge is holding.';
