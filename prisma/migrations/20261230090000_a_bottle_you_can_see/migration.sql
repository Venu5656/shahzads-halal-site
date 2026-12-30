-- Snapple gets the same grid the sodas got.
--
-- The column, the component and the generator all arrived with the cans in
-- 20261229080000_a_can_you_can_see; this migration only fills in the seven
-- bottles, because `ItemOrderForm` switches a group to the three-across
-- grid the moment any of its options has a picture. Nothing else changes.
--
-- Worth recording what the photographs cost to key. Every Snapple is dark
-- tea or dark juice behind clear PET, which is the exact shape that once
-- came out of the generator as an empty Mexican Coke bottle with a label
-- on it. They survive because the backdrop is removed by a flood fill
-- seeded from the border, which cannot reach liquid the bottle encloses.
-- Sweeping the threshold over them did move one number, though: the bottles
-- carried a ragged black fringe at the old setting of 1, and the Mexican
-- Coke does not actually break until somewhere past 6 — not at 2, as the
-- script used to claim. It now sits at 4, and the measurements are written
-- down beside it.

UPDATE "Option" o
SET "imagePath" = '/img/menu/drinks/' || o."slug" || '.webp'
FROM "OptionGroup" g
WHERE o."optionGroupId" = g."id"
  AND g."slug" = 'snapple-flavour'
  AND o."slug" IN (
    'lemon-tea', 'peach-tea', 'raspberry-tea', 'mango-madness',
    'kiwi-strawberry', 'orangeade', 'snapple-apple'
  );
