#!/usr/bin/env node
/**
 * Turns the DoorDash menu snapshot into the table that makes "Order now" land
 * on the right dish at the right store.
 *
 * order.online opens a dish when you append `?itemId=<id>` to a store's URL.
 * The ids belong to DoorDash and are per store, so Chicken Over Rice is
 * 44373243550 in New Brunswick and 44752435560 in Sayreville. There is no API
 * that hands these over — the Storefront endpoint that would have let us build
 * a cart here was deprecated — so the ids are read once and committed.
 *
 * The join is on the dish NAME, not on the id, which is the whole point: the
 * names are stable enough for a person to check by eye, and the ids are not.
 * NAMES below maps one of this site's slugs to what Shahzad called the same
 * dish on DoorDash, with a per-store spelling where he spelled it differently
 * ("Combo Over Rice" in Sayreville is "Chicken & Lamb Over Rice" elsewhere).
 *
 * Re-run after any DoorDash menu change:
 *
 *   node scripts/doordash-items.mjs            # write the module
 *   node scripts/doordash-items.mjs --check    # fail if it is out of date
 *
 * A dish that matches nothing is not an error. It is reported, and at runtime
 * it falls back to the store's menu page, which is where it went before any of
 * this existed.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const SNAPSHOT = join(here, "data/doordash-menu.tsv");
const OUT = join(here, "../src/lib/ordering/doordash-items.ts");

/** Store ids, in the order the generated table should read. */
const STORES = {
  "new-brunswick": "25676460",
  sayreville: "2565313",
  paterson: "36483057",
};

/**
 * This site's dish slug to its name on DoorDash.
 *
 * A string means Shahzad used the same name at all three. An object names the
 * stores where he did not. `null` means the dish is not on DoorDash at all —
 * written out rather than left absent, so the next person can see it was
 * looked at and decided, not missed.
 */
const NAMES = {
  // ---------------------------------------------------- Signature Platters
  "chicken-over-rice": "Chicken Over Rice",
  "lamb-over-rice": "Lamb Over Rice",
  "falafel-over-rice": "Falafel Over Rice",
  "fish-over-rice": "2 Pc Fish Over Rice",
  "shrimp-platter": "Shrimp Basket Over Rice",
  "chicken-kofta-kabab-over-rice": "Kofta Kebab Over Rice",
  "chicken-chapli-kabab": "Chicken Chapli Kebab Over Rice",
  "beef-chapli-kabab-rice": "Beef Chapli Kabab Over Rice",
  "mix-platter": {
    "new-brunswick": "Chicken & Lamb Over Rice",
    sayreville: "Combo Over Rice",
    paterson: "Chicken & Lamb Over Rice",
  },
  "chapli-kabab-mix": {
    "new-brunswick": "Chicken & Beef Chapli Kebab Over Rice",
    sayreville: "Chicken & Beef Chapli Kebab Mix Over Rice",
    paterson: "Chicken & Beef Chapli Kebab Mix Over Rice",
  },

  // ---------------------------------------------------- Salad Platters
  // Built for this site and never added to DoorDash. Until it is, the button
  // opens the chosen store's menu.
  "salad-platter": null,

  // ---------------------------------------------------- Gyros
  "chicken-gyro": "Chicken Gyro",
  "lamb-gyro": "Lamb Gyro",
  "combo-gyro": {
    "new-brunswick": "Chicken & Lamb Gyro",
    sayreville: "Combo Gyro",
    paterson: "Chicken & Lamb Gyro",
  },
  "falafel-gyro": "Falafel On Pita",
  "fish-pita": "2 Pc Fish On Pita",
  "kofta-kabab-gyro": "Chicken Kofta on Pita",
  "chicken-chapli-gyro": "Chicken Chapli Kabab on Pita",
  "mix-chapli-gyro": "Mix Chapli Gyro",
  "beef-chapli-gyro": "Beef Chapli Kabab on Pita",

  // ---------------------------------------------------- Sandwiches
  cheeseburger: "Cheeseburger",
  "double-cheese-burger": "Double Cheeseburger",
  "chicken-sandwich": "Chicken Sandwich",
  "fish-sandwich": "Fish Sandwich",
  "veggie-burger": "Veggie Burger",
  "crispy-chicken-burger": "Crispy Chicken Burger",
  "philly-cheesesteak": "Philly Cheese Steak",
  "chicken-cheesesteak": "Chicken Cheese Steak",
  // On the wall but not on DoorDash at any of the three.
  "grilled-chicken-sandwich": null,

  // ---------------------------------------------------- Wings
  "chicken-wings": {
    "new-brunswick": "6 Pc Regular Wings",
    sayreville: "6 Pc Regular Wings",
    paterson: "6 Pc Wings",
  },

  // ---------------------------------------------------- Sides
  // Where this site sells one dish with a size option and DoorDash sells two
  // separate items, the link goes to the smaller one, because that is the
  // price this site shows as "from".
  "french-fries": "French Fries Small",
  "waffle-fries": "Waffle Fries Small",
  "masala-fries": "Masala Fries Small",
  "curly-fries": "Curly Fries Small",
  "onion-rings": "Onion Rings Small",
  falafel: "4 Pc Falafel",
  "pita-bread": "Pita",
  salad: "Salad",
  "chicken-nuggets": "6 Pc Chicken Nuggets",
  "mozzarella-sticks": "6 Pcs Mozzarella Sticks",
  "chicken-tenders": {
    "new-brunswick": "3 Pc Chicken Tenders",
    sayreville: "3 Pc Chicken Tender",
    paterson: "3 Pc Chicken Tenders",
  },
  "chicken-tenders-6pc": {
    "new-brunswick": "6 Pc Chicken Tenders",
    sayreville: "6 Pc Chicken Tender",
    paterson: "6 Pc Chicken Tenders",
  },

  // ---------------------------------------------------- Desserts & Sweets
  "cheese-cake": "New York Cheesecake",
  "chocolate-cake": "Chocolate Cake",
  "red-velvet-cake": "Red Velvet Cake",
  "gulab-jamun": "Gulab Jamun",
  baklava: "Baklava",

  // ---------------------------------------------------- Beverages
  water: "Water",
  soda: "Soda",
  snapple: {
    "new-brunswick": "Snapple",
    sayreville: "Snapples",
    paterson: "Snapple",
  },

  // ---------------------------------------------------- Extra Sauces
  "dip-white-sauce": "White Sauce",
  "dip-hot-sauce": "Hot Sauce",
  "dip-green-sauce": "Green Sauce",
  "dip-bbq": "BBQ",
  // Sold in the shop, not listed on DoorDash.
  "dip-tahini": null,
  "dip-buffalo": null,
};

/**
 * Loose enough to survive how a menu is actually typed — "Kabab" and "Kebab",
 * "6 Pcs" and "6 Pc", a stray emoji, a trailing space, mixed case — and strict
 * enough that two different dishes never collide.
 */
function key(name) {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/kabab/g, "kebab")
    .replace(/\bpcs\b/g, "pc")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parsePrice(display) {
  return Math.round(Number(display.replace(/[^0-9.]/g, "")) * 100);
}

/** store id -> normalised dish name -> { itemId, priceCents } */
function readSnapshot() {
  const byStore = new Map(Object.values(STORES).map((id) => [id, new Map()]));
  const lines = readFileSync(SNAPSHOT, "utf8").split("\n");

  for (const line of lines) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [storeId, , itemId, price, name] = line.split("\t");
    const shelf = byStore.get(storeId);
    if (!shelf) throw new Error(`Snapshot has store ${storeId}, which is not one of ours.`);

    const k = key(name);
    const priceCents = parsePrice(price);
    const seen = shelf.get(k);
    // Paterson lists Chicken Gyro twice, at $9.99 and $13.99. Nobody should be
    // sent to the dearer of two identical dishes, so the cheaper one wins and
    // the clash is reported.
    if (!seen) {
      shelf.set(k, { itemId, priceCents, name: name.trim(), clashes: [] });
    } else if (priceCents < seen.priceCents) {
      shelf.set(k, { itemId, priceCents, name: name.trim(), clashes: [...seen.clashes, seen.itemId] });
    } else {
      seen.clashes.push(itemId);
    }
  }
  return byStore;
}

function build() {
  const snapshot = readSnapshot();
  const table = {};
  const unmatched = [];
  const declinedOnPurpose = [];
  const clashes = [];

  for (const [slug, spec] of Object.entries(NAMES)) {
    if (spec === null) {
      declinedOnPurpose.push(slug);
      continue;
    }
    const perStore = {};
    for (const [storeSlug, storeId] of Object.entries(STORES)) {
      const wanted = typeof spec === "string" ? spec : spec[storeSlug];
      if (!wanted) continue;
      const hit = snapshot.get(storeId).get(key(wanted));
      if (!hit) {
        unmatched.push(`${slug} @ ${storeSlug} (looked for "${wanted}")`);
        continue;
      }
      if (hit.clashes.length) {
        clashes.push(`${storeSlug}: "${hit.name}" is listed ${hit.clashes.length + 1} times`);
      }
      perStore[storeSlug] = { itemId: hit.itemId, priceCents: hit.priceCents };
    }
    if (Object.keys(perStore).length) table[slug] = perStore;
  }

  return { table, unmatched, declinedOnPurpose, clashes };
}

function render({ table }) {
  const rows = Object.entries(table)
    .map(([slug, stores]) => {
      const inner = Object.entries(stores)
        .map(([s, { itemId, priceCents }]) => `    "${s}": { itemId: "${itemId}", priceCents: ${priceCents} },`)
        .join("\n");
      return `  "${slug}": {\n${inner}\n  },`;
    })
    .join("\n");

  return `// Generated by scripts/doordash-items.mjs — do not edit by hand.
// Source: scripts/data/doordash-menu.tsv (read 2026-12-10).
//
// One of this site's dish slugs to the id DoorDash gave the same dish at each
// store, so "Order now" on a dish can open THAT dish at the store the customer
// chose. priceCents is what DoorDash was charging when this was read; it is
// kept for comparison against this site's own price, not to display.
//
// A dish missing from this table, or from one store inside it, is expected:
// the button falls back to that store's menu page.

import type { StoreSlug } from "@/lib/stores";

export type DoordashItem = { itemId: string; priceCents: number };

export const DOORDASH_ITEMS: Record<string, Partial<Record<StoreSlug, DoordashItem>>> = {
${rows}
};
`;
}

const result = build();
const text = render(result);
const check = process.argv.includes("--check");

if (check) {
  const current = (() => {
    try {
      return readFileSync(OUT, "utf8");
    } catch {
      return "";
    }
  })();
  if (current !== text) {
    console.error("doordash-items.ts is out of date. Run: node scripts/doordash-items.mjs");
    process.exit(1);
  }
  console.log("doordash-items.ts is up to date.");
} else {
  writeFileSync(OUT, text);
  console.log(`Wrote ${OUT}`);
}

const linked = Object.keys(result.table).length;
console.log(`\n${linked} dishes linked to DoorDash.`);
console.log(`${result.declinedOnPurpose.length} deliberately not linked: ${result.declinedOnPurpose.join(", ")}`);
if (result.unmatched.length) {
  console.log(`\n${result.unmatched.length} could not be matched:`);
  for (const u of result.unmatched) console.log(`  - ${u}`);
}
if (result.clashes.length) {
  console.log(`\nDuplicate listings on DoorDash (cheaper one used, worth telling Shahzad):`);
  for (const c of [...new Set(result.clashes)]) console.log(`  - ${c}`);
}
