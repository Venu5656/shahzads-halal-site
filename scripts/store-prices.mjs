#!/usr/bin/env node
/**
 * Fills in what each shop charges, from what DoorDash was charging.
 *
 * The site showed one price to everybody and was wrong in both directions:
 * dearer than the ordering page on eleven dishes, CHEAPER on six — Falafel on
 * Pita read $10.99 here and cost $8.99 there. Wrong in one direction is
 * survivable because a regular learns to compensate; wrong in both is not.
 *
 * So this seeds a StorePrice row per shop per dish from the DoorDash snapshot,
 * which is the number the customer actually pays. After that the numbers are
 * Shahzad's: he edits them in the manager, per shop, and this script does not
 * run again unless somebody asks it to.
 *
 * That is the important bit. This is a STARTING POINT, not a feed. If it ran
 * on a schedule, the site's prices would silently follow DoorDash and the
 * manager would stop meaning anything — and the snapshot itself would still
 * only be as fresh as the last time somebody re-read it.
 *
 *   node scripts/store-prices.mjs --dry-run     # show what would change
 *   node scripts/store-prices.mjs               # write the rows
 *   node scripts/store-prices.mjs --force       # overwrite prices already set
 *
 * Without --force, a shop price that already exists is left alone, so running
 * this twice never undoes Shahzad's own edits. That makes it safe to re-run
 * after adding a dish.
 */

import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const prisma = new PrismaClient();

const dryRun = process.argv.includes("--dry-run");
const force = process.argv.includes("--force");

/**
 * Read the generated table without importing TypeScript.
 *
 * The alternative is a tsx dependency in a script that runs against the live
 * database, and the table is a flat literal that a regex reads exactly.
 */
function readItems() {
  const src = readFileSync(join(here, "../src/lib/ordering/doordash-items.ts"), "utf8");
  const out = new Map();
  for (const block of src.matchAll(/"([a-z0-9-]+)":\s*\{([\s\S]*?)\n  \},/g)) {
    const perStore = new Map();
    for (const row of block[2].matchAll(
      /"([a-z-]+)":\s*\{ itemId: "(\d+)", priceCents: (\d+) \}/g,
    )) {
      perStore.set(row[1], Number(row[3]));
    }
    if (perStore.size) out.set(block[1], perStore);
  }
  if (!out.size) throw new Error("Read no dishes out of doordash-items.ts — has its shape changed?");
  return out;
}

const money = (c) => `$${(c / 100).toFixed(2)}`;

async function main() {
  const items = readItems();
  const dishes = await prisma.menuItem.findMany({
    where: { isActive: true },
    select: { id: true, slug: true, name: true, basePriceCents: true },
  });
  const existing = await prisma.storePrice.findMany({
    select: { storeSlug: true, menuItemId: true, priceCents: true },
  });
  const already = new Map(existing.map((r) => [`${r.storeSlug}:${r.menuItemId}`, r.priceCents]));

  const writes = [];
  const removals = [];
  const kept = [];
  const noDoordashPrice = [];

  for (const dish of dishes) {
    const perStore = items.get(dish.slug);
    if (!perStore) {
      noDoordashPrice.push(dish.slug);
      continue;
    }
    for (const [storeSlug, priceCents] of perStore) {
      const key = `${storeSlug}:${dish.id}`;
      const current = already.get(key);
      if (current !== undefined && !force) {
        if (current !== priceCents) kept.push({ dish, storeSlug, current, priceCents });
        continue;
      }
      if (current === priceCents) continue;
      // A row that just repeats the counter price earns nothing and costs
      // something: it has to be maintained, it quietly stops a counter price
      // edit from reaching that shop, and the manager labels it "Paterson
      // only" when it is nothing of the kind. Most of the menu is the same
      // price everywhere, so only the differences are written down.
      if (priceCents === dish.basePriceCents) {
        // An existing row that has become redundant — because the price was
        // corrected down to the counter price — is removed rather than left
        // sitting there saying something untrue.
        if (current !== undefined) {
          removals.push({ dish, storeSlug, current, priceCents });
        }
        continue;
      }
      writes.push({ dish, storeSlug, priceCents, from: current ?? dish.basePriceCents });
    }
  }

  for (const w of writes) {
    const was = w.from === null ? "unpriced" : money(w.from);
    console.log(
      `${w.storeSlug.padEnd(14)} ${w.dish.name.slice(0, 34).padEnd(34)} ${was.padStart(9)} -> ${money(w.priceCents)}`,
    );
  }

  for (const r of removals) {
    console.log(
      `${r.storeSlug.padEnd(14)} ${r.dish.name.slice(0, 34).padEnd(34)} ${money(r.current).padStart(9)} -> counter price (${money(r.priceCents)}), row removed`,
    );
  }

  if (kept.length) {
    console.log(`\nLeft alone — already set, and --force was not given:`);
    for (const k of kept) {
      console.log(
        `  ${k.storeSlug.padEnd(14)} ${k.dish.name.slice(0, 34).padEnd(34)} stays ${money(k.current)} (DoorDash says ${money(k.priceCents)})`,
      );
    }
  }

  if (noDoordashPrice.length) {
    console.log(
      `\n${noDoordashPrice.length} dishes have no DoorDash price and keep the counter price: ${noDoordashPrice.join(", ")}`,
    );
  }

  if (dryRun) {
    console.log(
      `\n--dry-run: nothing written. ${writes.length} rows would change, ${removals.length} would be removed.`,
    );
    return;
  }

  // One transaction: a half-applied price list is a menu that disagrees with
  // itself, and it would be live the moment the first row landed.
  await prisma.$transaction([
    ...writes.map((w) =>
      prisma.storePrice.upsert({
        where: { storeSlug_menuItemId: { storeSlug: w.storeSlug, menuItemId: w.dish.id } },
        create: { storeSlug: w.storeSlug, menuItemId: w.dish.id, priceCents: w.priceCents },
        update: { priceCents: w.priceCents },
      }),
    ),
    ...removals.map((r) =>
      prisma.storePrice.deleteMany({
        where: { storeSlug: r.storeSlug, menuItemId: r.dish.id },
      }),
    ),
  ]);
  console.log(`\nWrote ${writes.length} shop prices, removed ${removals.length}.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
