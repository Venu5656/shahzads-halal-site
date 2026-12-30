/**
 * The menu, transcribed from the printed menu in the shop
 * (`menu prices/Screenshot 2026-09-27 at 6.52.48 PM.png`).
 *
 * Names, prices and category names are the board's, exactly. Where a printed
 * row carries its sizes in the name — "Fries (Sm / Lg)", "Falafel 4Pc / 8Pc" —
 * the sizes become an option group and the name is the dish, so one card holds
 * one dish and the price moves with the choice.
 *
 * This module is the source of truth for the database seed. Everything the
 * customer sees is read from the database, never from here.
 *
 * Money is integer cents. Option prices are the *difference* from the item's
 * base price.
 */

export type MenuTag = { kind: "star" | "veg"; label: string };

export type SeedMenuItem = {
  slug: string;
  name: string;
  category: CategoryName;
  /** Path under /public. */
  imagePath: string;
  description: string;
  /**
   * Base price in cents — the cheapest configuration. Null means unpriced,
   * which shows as "Ask in store" and cannot be added to a cart.
   */
  basePriceCents: number | null;
  tags: MenuTag[];
  /** Option group slugs, in the order they appear on the item. */
  optionGroups: string[];
  /** Defaults to true. New Jersey exempts unflavoured bottled water. */
  isTaxable?: boolean;
};

/** Exactly the section names on the printed menu, in its order. */
/**
 * The sections, with their slugs written down rather than derived.
 *
 * The slug used to be slugify(name), which made the printed label and the
 * URL the same string. That is fine until somebody renames a section: the
 * seed upserts categories BY SLUG, so "Platters" becoming "Signature
 * Platters" would not have renamed anything — it would have created a second,
 * empty category and left the first one behind, while #platters on the
 * homepage, the hero's own button and the plate carousel's filter all went on
 * pointing at a section that no longer had a name.
 *
 * So the two are separate now. The name is what the board says and may change
 * whenever Shahzad likes; the slug is an address and does not move.
 */
/*
 * Seven sections, not nine.
 *
 * The salad platter is a platter — one dish whose meat is the choice — and
 * a section of its own for a single item made the menu look longer than it
 * is. The pots of sauce are a side you add to an order, which is what the
 * Sides section is. Both moved rather than being dropped; nothing left the
 * menu, there are just fewer tabs between a customer and the food.
 */
export const CATEGORIES = [
  { name: "Signature Platters", slug: "platters" },
  { name: "Gyros", slug: "gyros" },
  { name: "Sandwiches", slug: "sandwiches" },
  { name: "Wings", slug: "wings" },
  { name: "Sides", slug: "sides" },
  // "and", not "&": this is the slug already in the database, and the menu
  // page groups add-ons by it.
  { name: "Desserts & Sweets", slug: "desserts-and-sweets" },
  { name: "Beverages", slug: "beverages" },
] as const;

export type CategoryName = (typeof CATEGORIES)[number]["name"];

// ---------------------------------------------------------------- sauces

/*
 * Moved to `src/lib/menu/sauces.ts` and re-exported here, so the client-side
 * dish picker can read their colours without importing this whole file.
 * Every existing importer of `@/lib/menu-data` is unaffected.
 */
export { SAUCES, WING_SAUCES, CHOOSABLE_SAUCES, type Sauce } from "@/lib/menu/sauces";
import { SAUCES, WING_SAUCES, CHOOSABLE_SAUCES } from "@/lib/menu/sauces";

// --------------------------------------------------------- option groups

export type SeedOption = {
  slug: string;
  name: string;
  /** Added to the item's base price, in cents. */
  priceCents: number;
  /**
   * A photograph of this choice, for the groups worth showing rather than
   * listing. Only the cans have one; see the note on soda-flavour.
   */
  imagePath?: string;
};

export type SeedOptionGroup = {
  slug: string;
  name: string;
  hint?: string;
  minSelect: number;
  maxSelect: number;
  options: SeedOption[];
};

const sauceOptions = (priceCents: number): SeedOption[] =>
  CHOOSABLE_SAUCES.map((s) => ({ slug: s.slug, name: s.name, priceCents }));

/**
 * A drink option's photograph, as committed by `scripts/drink-photos.mjs`.
 *
 * The slug is the filename, so the only way to get this wrong is to name an
 * option before its photo exists — which the e2e test catches, because the
 * picker then asks the browser for a tile that 404s.
 */
const drinkPhoto = (slug: string) => `/img/menu/drinks/${slug}.webp`;

export const OPTION_GROUPS: SeedOptionGroup[] = [
  {
    slug: "sauce-choice",
    name: "Sauce",
    // No cap. The owner's instruction is that somebody can have as many as
    // they want, so the maximum is simply however many sauces there are —
    // a real number rather than an unbounded one, because the picker and the
    // server validator both need something to check against.
    hint: "Free with platters and gyros. Take as many as you like.",
    minSelect: 0,
    maxSelect: CHOOSABLE_SAUCES.length,
    options: sauceOptions(0),
  },
  {
    slug: "rice-style",
    name: "Rice",
    minSelect: 1,
    maxSelect: 1,
    options: [
      { slug: "regular-rice", name: "Regular rice", priceCents: 0 },
      // "Spicy Rice FREE" on the board.
      { slug: "spicy-rice", name: "Spicy rice", priceCents: 0 },
    ],
  },
  {
    slug: "platter-extras",
    name: "Make it bigger",
    minSelect: 0,
    maxSelect: 4,
    options: [
      { slug: "extra-protein", name: "Extra protein", priceCents: 300 },
      { slug: "add-fries", name: "Add fries", priceCents: 200 },
      { slug: "add-pita", name: "Add pita", priceCents: 200 },
      // The board prints "No Salad +$2"; the owner asked for it to be free.
      // See OPEN-QUESTIONS.md — his instruction wins until he says otherwise.
      { slug: "no-salad", name: "No salad", priceCents: 0 },
    ],
  },
  {
    // The salad platter is one dish and the protein is the choice, so this
    // group is required: an order with no meat picked is not an order.
    slug: "salad-meat",
    name: "Choose your meat",
    minSelect: 1,
    maxSelect: 1,
    options: [
      { slug: "chicken", name: "Chicken", priceCents: 0 },
      { slug: "lamb", name: "Lamb", priceCents: 0 },
      { slug: "chicken-kofta", name: "Chicken Kofta", priceCents: 0 },
      { slug: "chicken-chapli", name: "Chicken Chapli", priceCents: 0 },
      { slug: "falafel", name: "Falafel", priceCents: 0 },
      { slug: "fish", name: "Fish", priceCents: 0 },
      { slug: "shrimp", name: "Shrimp", priceCents: 0 },
      // The three that cost more over rice cost more here, by the same
      // amounts, so the two halves of the menu cannot drift apart. Nothing is
      // priced BELOW the base: fish and falafel are a dollar less as a rice
      // platter, and whether that discount carries over is Shahzad's call
      // rather than something to assume.
      { slug: "chicken-lamb-mix", name: "Chicken & Lamb Mix", priceCents: 100 },
      { slug: "beef-chapli", name: "Beef Chapli", priceCents: 100 },
      { slug: "mix-chapli", name: "Mix Chapli", priceCents: 200 },
    ],
  },
  {
    // The platter group with "No salad" taken out of it, which would be a
    // strange thing to offer on a salad.
    slug: "salad-extras",
    name: "Make it bigger",
    minSelect: 0,
    maxSelect: 3,
    options: [
      { slug: "extra-protein", name: "Extra protein", priceCents: 300 },
      { slug: "add-fries", name: "Add fries", priceCents: 200 },
      { slug: "add-pita", name: "Add pita", priceCents: 200 },
    ],
  },
  {
    // "Add Fries & Soda +$5" under GYROS.
    slug: "meal-deal-gyro",
    name: "Make it a meal",
    minSelect: 0,
    maxSelect: 1,
    options: [{ slug: "fries-and-soda", name: "Add fries and a soda", priceCents: 500 }],
  },
  {
    // "Add Fries & Soda +$4.99" under SANDWICHES — a penny less than the gyro.
    slug: "meal-deal-sandwich",
    name: "Make it a meal",
    minSelect: 0,
    maxSelect: 1,
    options: [{ slug: "fries-and-soda", name: "Add fries and a soda", priceCents: 499 }],
  },
  {
    slug: "wing-size",
    name: "How many",
    minSelect: 1,
    maxSelect: 1,
    options: [
      { slug: "6-pc", name: "6 Pc", priceCents: 0 },
      { slug: "12-pc", name: "12 Pc", priceCents: 800 },
      { slug: "18-pc", name: "18 Pc", priceCents: 1700 },
      { slug: "21-pc", name: "21 Pc", priceCents: 2200 },
    ],
  },
  {
    slug: "wing-sauce",
    name: "Wing sauce",
    hint: "Tossed on. Pick one.",
    minSelect: 1,
    maxSelect: 1,
    options: WING_SAUCES.map((s) => ({ slug: s.slug, name: s.name, priceCents: 0 })),
  },
  {
    slug: "falafel-size",
    name: "How many",
    minSelect: 1,
    maxSelect: 1,
    options: [
      { slug: "4-pc", name: "4 Pc", priceCents: 0 },
      { slug: "8-pc", name: "8 Pc", priceCents: 400 },
    ],
  },
  {
    slug: "side-size",
    name: "Size",
    minSelect: 1,
    maxSelect: 1,
    options: [
      { slug: "sm", name: "Sm", priceCents: 0 },
      { slug: "lg", name: "Lg", priceCents: 200 },
    ],
  },
  /*
   * Every cold can, and the one glass bottle, under a single item.
   *
   * The alternative was a card each, and at ten drinks that would have made
   * Beverages the biggest section on a fifty-six item menu — $1.99 cans
   * carrying the same weight on the page as a $13.99 platter. Nobody browses
   * drinks: by the time somebody is here they have decided they want one and
   * are only choosing a brand, which is recognition rather than discovery.
   * So it is one card and a picker.
   *
   * Every one of them is $1.99, which is why no option carries a surcharge —
   * the glass Mexican Coke and the 8.4oz Palestina included. If that ever
   * stops being true, priceCents is per option and the picker already shows
   * the difference.
   *
   * The ticket reads `1x Soda` then `  - Dr Pepper`, which is unambiguous
   * because no flavour here is also the name of an item. That is the trap
   * the sauce pots fell into; see 20261229030000_a_pot_of_sauce_says_sauce.
   */
  {
    slug: "soda-flavour",
    name: "Which one",
    minSelect: 1,
    maxSelect: 1,
    options: [
      { slug: "coke", name: "Coke", priceCents: 0, imagePath: drinkPhoto("coke") },
      { slug: "diet-coke", name: "Diet Coke", priceCents: 0, imagePath: drinkPhoto("diet-coke") },
      { slug: "sprite", name: "Sprite", priceCents: 0, imagePath: drinkPhoto("sprite") },
      { slug: "ginger-ale", name: "Ginger Ale", priceCents: 0, imagePath: drinkPhoto("ginger-ale") },
      { slug: "dr-pepper", name: "Dr Pepper", priceCents: 0, imagePath: drinkPhoto("dr-pepper") },
      { slug: "sunkist-orange", name: "Sunkist Orange", priceCents: 0, imagePath: drinkPhoto("sunkist-orange") },
      { slug: "cc-pineapple", name: "C&C Pineapple", priceCents: 0, imagePath: drinkPhoto("cc-pineapple") },
      { slug: "brisk-lemon-iced-tea", name: "Brisk Lemon Iced Tea", priceCents: 0, imagePath: drinkPhoto("brisk-lemon-iced-tea") },
      { slug: "palestina-cola", name: "Palestina Cola", priceCents: 0, imagePath: drinkPhoto("palestina-cola") },
      // Named for the glass on purpose: it is the one drink here a runner
      // has to reach for somewhere different, and the ticket is where they
      // find that out.
      { slug: "mexican-coke", name: "Mexican Coke (Glass)", priceCents: 0, imagePath: drinkPhoto("mexican-coke") },
    ],
  },
  /*
   * Snapple could not be chosen at all before this.
   *
   * Its description read "Whatever flavour the fridge is holding", and the
   * ticket printed `1x Snapple` with nothing under it — so the customer did
   * not pick and the runner guessed. That is the same fault as `1x Mix
   * Chapli`, and it was hiding in a drink rather than a dish.
   */
  {
    slug: "snapple-flavour",
    name: "Which one",
    minSelect: 1,
    maxSelect: 1,
    /*
     * Pictured, like the sodas, and for the same reason: Snapple is a
     * label you recognise rather than a name you read. Seven rows of text
     * is most of a phone screen; seven bottles is three rows.
     */
    options: [
      { slug: "lemon-tea", name: "Lemon Tea", priceCents: 0, imagePath: drinkPhoto("lemon-tea") },
      { slug: "peach-tea", name: "Peach Tea", priceCents: 0, imagePath: drinkPhoto("peach-tea") },
      { slug: "raspberry-tea", name: "Raspberry Tea", priceCents: 0, imagePath: drinkPhoto("raspberry-tea") },
      { slug: "mango-madness", name: "Mango Madness", priceCents: 0, imagePath: drinkPhoto("mango-madness") },
      { slug: "kiwi-strawberry", name: "Kiwi Strawberry", priceCents: 0, imagePath: drinkPhoto("kiwi-strawberry") },
      { slug: "orangeade", name: "Orangeade", priceCents: 0, imagePath: drinkPhoto("orangeade") },
      { slug: "snapple-apple", name: "Snapple Apple", priceCents: 0, imagePath: drinkPhoto("snapple-apple") },
    ],
  },
  {
    slug: "extra-sauce",
    name: "Extra sauce on the side",
    hint: "75¢ each.",
    minSelect: 0,
    maxSelect: CHOOSABLE_SAUCES.length,
    options: sauceOptions(75),
  },
];

// ------------------------------------------------------------------ items

const PLATTER_GROUPS = ["rice-style", "sauce-choice", "platter-extras", "extra-sauce"];
// Everything a rice platter offers except the rice.
const SALAD_GROUPS = ["salad-meat", "sauce-choice", "salad-extras", "extra-sauce"];
const GYRO_GROUPS = ["sauce-choice", "meal-deal-gyro", "extra-sauce"];
const SANDWICH_GROUPS = ["meal-deal-sandwich"];

const pending = (slug: string) => `/img/menu/extras/pending-${slug}.svg`;

export const MENU_ITEMS: SeedMenuItem[] = [
  // --------------------------------------------------------- PLATTERS
  // "Over brown basmati rice · salad · Shahzad's sauces"
  {
    slug: "fish-over-rice",
    name: "2 Pc Fish over Rice",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/fish-over-rice.webp",
    description: "Two fried fish fillets over brown basmati with salad and your sauce.",
    basePriceCents: 1199,
    tags: [],
    optionGroups: PLATTER_GROUPS,
  },
  {
    slug: "falafel-over-rice",
    name: "Falafel over Rice",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/falafel-over-rice.webp",
    description:
      "Crispy falafel over brown basmati with a side salad and your choice of sauce.",
    basePriceCents: 1199,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: PLATTER_GROUPS,
  },
  {
    slug: "chicken-over-rice",
    name: "Chicken over Rice",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/chicken-over-rice.webp",
    description:
      "Marinated chicken chopped hot off the flat-top, over brown basmati with salad.",
    basePriceCents: 1299,
    tags: [{ kind: "star", label: "Popular" }],
    optionGroups: PLATTER_GROUPS,
  },
  {
    slug: "lamb-over-rice",
    name: "Lamb over Rice",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/lamb-over-rice.webp",
    description: "Lamb cut from the spit and crisped on the griddle, over brown basmati.",
    basePriceCents: 1299,
    tags: [],
    optionGroups: PLATTER_GROUPS,
  },
  {
    slug: "chicken-kofta-kabab-over-rice",
    name: "Chicken Kofta Kabab over Rice",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/chicken-kofta-kabab-over-rice.webp",
    description:
      "Freshly ground chicken with herbs and spices, chopped and served over rice.",
    basePriceCents: 1299,
    tags: [],
    optionGroups: PLATTER_GROUPS,
  },
  {
    slug: "chicken-chapli-kabab",
    name: "Chicken Chapli Kabab over Rice",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/chicken-chapli-kabab.webp",
    description: "Spiced chicken chapli patties over rice with a crisp side salad.",
    basePriceCents: 1299,
    tags: [],
    optionGroups: PLATTER_GROUPS,
  },
  {
    slug: "shrimp-platter",
    name: "Shrimp Platter",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/shrimp-platter.webp",
    description: "Fried shrimp over brown basmati with salad and your sauce.",
    basePriceCents: 1299,
    tags: [{ kind: "star", label: "New" }],
    optionGroups: PLATTER_GROUPS,
  },
  {
    slug: "beef-chapli-kabab-rice",
    name: "Beef Chapli Kabab over Rice",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/beef-chapli-kabab-rice.webp",
    description: "Savory beef chapli kebabs over seasoned rice with a crisp side salad.",
    basePriceCents: 1399,
    tags: [],
    optionGroups: PLATTER_GROUPS,
  },
  {
    slug: "mix-platter",
    name: "Lamb & Chicken Mix over Rice",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/mix-platter.webp",
    description:
      "Chicken and lamb together over brown basmati, with salad and any of Shahzad's sauces.",
    basePriceCents: 1399,
    tags: [{ kind: "star", label: "Signature" }],
    optionGroups: PLATTER_GROUPS,
  },
  {
    slug: "chapli-kabab-mix",
    name: "Chapli Kabab Mix over Rice",
    category: "Signature Platters",
    imagePath: "/img/menu/plate/chapli-kabab-mix.webp",
    description: "Chicken and beef chapli kebabs together over rice, with salad.",
    basePriceCents: 1499,
    tags: [],
    optionGroups: PLATTER_GROUPS,
  },


  // One dish, and the meat is the choice. The rice platters are ten separate
  // dishes because the board prints them that way; this is one because the
  // only thing that varies is what goes on top of it — which is also why it
  // sits with the platters rather than in a section containing only itself.
  {
    slug: "salad-platter",
    name: "Salad Platter",
    category: "Signature Platters",
    imagePath: pending("salad-platter"),
    description:
      "Everything off the flat-top over a chopped salad instead of rice, with your choice of meat and sauce.",
    basePriceCents: 1299,
    tags: [{ kind: "star", label: "New" }],
    optionGroups: SALAD_GROUPS,
  },
  // ------------------------------------------------------------ GYROS
  // "Pita · salad · sauces | Add Fries & Soda +$5"
  {
    slug: "chicken-gyro",
    name: "Chicken Gyro",
    category: "Gyros",
    imagePath: "/img/menu/plate/chicken-gyro.webp",
    description: "Chopped chicken, lettuce, tomato and sauce wrapped in warm pita.",
    basePriceCents: 999,
    tags: [{ kind: "star", label: "Popular" }],
    optionGroups: GYRO_GROUPS,
  },
  {
    slug: "lamb-gyro",
    name: "Lamb Gyro",
    category: "Gyros",
    imagePath: "/img/menu/cutout/lamb-gyro.webp",
    description: "Lamb with salad in pita — white, hot, tahini, buffalo or green.",
    basePriceCents: 999,
    tags: [],
    optionGroups: GYRO_GROUPS,
  },
  {
    slug: "combo-gyro",
    name: "Chicken & Lamb Gyro",
    category: "Gyros",
    imagePath: "/img/menu/plate/combo-gyro.webp",
    description: "Chicken and lamb together in warm pita with salad and your sauce.",
    basePriceCents: 999,
    tags: [],
    optionGroups: GYRO_GROUPS,
  },
  {
    slug: "falafel-gyro",
    name: "Falafel on Pita",
    category: "Gyros",
    imagePath: "/img/menu/plate/falafel-gyro.webp",
    description: "Crispy falafel, lettuce, tomato, onion and pickles on grilled pita.",
    basePriceCents: 1099,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: GYRO_GROUPS,
  },
  {
    slug: "fish-pita",
    name: "2 Pc Fish Pita",
    category: "Gyros",
    imagePath: "/img/menu/plate/fish-pita.webp",
    description: "Two fried fish fillets in pita with salad and sauce.",
    basePriceCents: 1099,
    tags: [],
    optionGroups: GYRO_GROUPS,
  },
  {
    slug: "kofta-kabab-gyro",
    name: "Kofta Kabab Gyro",
    category: "Gyros",
    imagePath: "/img/menu/plate/kofta-kabab-gyro.webp",
    description: "Ground chicken kofta with salad, wrapped in warm pita.",
    basePriceCents: 1099,
    tags: [],
    optionGroups: GYRO_GROUPS,
  },
  {
    slug: "chicken-chapli-gyro",
    name: "Chicken Chapli Gyro",
    category: "Gyros",
    imagePath: "/img/menu/plate/chicken-chapli-gyro.webp",
    description: "Spiced chicken chapli patty in pita with salad and sauce.",
    basePriceCents: 1099,
    tags: [],
    optionGroups: GYRO_GROUPS,
  },
  {
    slug: "mix-chapli-gyro",
    name: "Mix Chapli Gyro",
    category: "Gyros",
    imagePath: "/img/menu/plate/mix-chapli-gyro.webp",
    description: "Chicken and beef chapli together in pita with salad.",
    basePriceCents: 1099,
    tags: [],
    optionGroups: GYRO_GROUPS,
  },
  {
    slug: "beef-chapli-gyro",
    name: "Beef Chapli Gyro",
    category: "Gyros",
    imagePath: "/img/menu/plate/beef-chapli-gyro.webp",
    description: "Beef chapli patty in warm pita with salad and your sauce.",
    basePriceCents: 1199,
    tags: [],
    optionGroups: GYRO_GROUPS,
  },

  // ------------------------------------------------------- SANDWICHES
  // "Add Fries & Soda +$4.99"
  {
    slug: "cheeseburger",
    name: "Cheese Burger",
    category: "Sandwiches",
    imagePath: "/img/menu/plate/cheeseburger.webp",
    description: "Griddled patty with melted cheese, grilled onions, lettuce and tomato.",
    basePriceCents: 699,
    tags: [],
    optionGroups: SANDWICH_GROUPS,
  },
  {
    slug: "chicken-sandwich",
    name: "Chicken Sandwich",
    category: "Sandwiches",
    imagePath: "/img/menu/plate/chicken-sandwich.webp",
    description: "Fried chicken with lettuce, tomato and red onion on a soft roll.",
    basePriceCents: 699,
    tags: [],
    optionGroups: SANDWICH_GROUPS,
  },
  {
    slug: "fish-sandwich",
    name: "Fish Sandwich",
    category: "Sandwiches",
    imagePath: "/img/menu/plate/fish-sandwich.webp",
    description: "Fried fish fillet with lettuce, tomato and sauce in a toasted bun.",
    basePriceCents: 699,
    tags: [],
    optionGroups: SANDWICH_GROUPS,
  },
  {
    slug: "veggie-burger",
    name: "Veggie Burger",
    category: "Sandwiches",
    imagePath: "/img/menu/plate/veggie-burger.webp",
    description: "Veggie patty with lettuce, tomato and sauce in a toasted bun.",
    basePriceCents: 699,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: SANDWICH_GROUPS,
  },
  {
    slug: "crispy-chicken-burger",
    name: "Crispy Chicken Burger",
    category: "Sandwiches",
    imagePath: "/img/menu/plate/crispy-chicken-burger.webp",
    description: "Fried chicken fillet, lettuce and mayo in a toasted bun.",
    basePriceCents: 799,
    tags: [],
    optionGroups: SANDWICH_GROUPS,
  },
  {
    slug: "grilled-chicken-sandwich",
    name: "Grilled Chicken Sandwich",
    category: "Sandwiches",
    imagePath: "/img/menu/plate/grilled-chicken-sandwich.webp",
    description: "Chicken breast off the grill with lettuce, tomato and red onion in a toasted bun.",
    basePriceCents: 799,
    tags: [{ kind: "star", label: "New" }],
    optionGroups: SANDWICH_GROUPS,
  },
  {
    slug: "double-cheese-burger",
    name: "Double Cheese Burger",
    category: "Sandwiches",
    imagePath: "/img/menu/plate/double-cheese-burger.webp",
    description: "Two patties, double cheese, grilled onions, lettuce and tomato.",
    basePriceCents: 999,
    tags: [],
    optionGroups: SANDWICH_GROUPS,
  },
  {
    slug: "philly-cheesesteak",
    name: "Philly Cheese Steak",
    category: "Sandwiches",
    imagePath: "/img/menu/plate/philly-cheesesteak.webp",
    description: "Cheese, onion, green pepper, ketchup and mayonnaise on a toasted roll.",
    basePriceCents: 1099,
    tags: [{ kind: "star", label: "Must-try" }],
    optionGroups: SANDWICH_GROUPS,
  },
  {
    slug: "chicken-cheesesteak",
    name: "Chicken Cheese Steak",
    category: "Sandwiches",
    imagePath: "/img/menu/plate/chicken-cheesesteak.webp",
    description: "Chopped chicken, cheese, onion and green pepper with ketchup and mayo.",
    basePriceCents: 1099,
    tags: [],
    optionGroups: SANDWICH_GROUPS,
  },

  // ------------------------------------------------------------ WINGS
  {
    slug: "chicken-wings",
    name: "Wings",
    category: "Wings",
    imagePath: "/img/menu/plate/chicken-wings.webp",
    description:
      "Fried to order and tossed in the sauce you pick. Six, twelve, eighteen or twenty-one.",
    basePriceCents: 999,
    tags: [],
    optionGroups: ["wing-size", "wing-sauce"],
  },

  // ------------------------------------------------------------ SIDES
  {
    slug: "pita-bread",
    name: "Pita Bread",
    category: "Sides",
    imagePath: pending("pita-bread"),
    description: "Warm pita, straight off the griddle.",
    basePriceCents: 199,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: [],
  },
  {
    slug: "french-fries",
    name: "Fries",
    category: "Sides",
    imagePath: "/img/menu/plate/french-fries.webp",
    description: "Golden fries, straight out of the fryer.",
    basePriceCents: 399,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: ["side-size"],
  },
  {
    slug: "salad",
    name: "Salad",
    category: "Sides",
    imagePath: pending("salad"),
    description: "Crisp greens, cucumber, tomato and onion.",
    basePriceCents: 399,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: [],
  },
  {
    slug: "onion-rings",
    name: "Onion Rings",
    category: "Sides",
    imagePath: "/img/menu/plate/onion-rings.webp",
    description: "Crispy battered rings, fried golden.",
    basePriceCents: 499,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: ["side-size"],
  },
  {
    slug: "waffle-fries",
    name: "Waffle Fries",
    category: "Sides",
    imagePath: "/img/menu/plate/waffle-fries.webp",
    description: "Thick-cut waffle fries, crisp at the edges.",
    basePriceCents: 499,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: ["side-size"],
  },
  {
    slug: "masala-fries",
    name: "Masala Fries",
    category: "Sides",
    imagePath: pending("masala-fries"),
    description: "Golden fries tossed in house masala seasoning.",
    basePriceCents: 499,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: ["side-size"],
  },
  {
    slug: "curly-fries",
    name: "Curly Fries",
    category: "Sides",
    imagePath: pending("curly-fries"),
    description: "Seasoned curly fries, fried crisp.",
    basePriceCents: 499,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: ["side-size"],
  },
  {
    slug: "chicken-nuggets",
    name: "6 Pc Nuggets",
    category: "Sides",
    imagePath: "/img/menu/plate/chicken-nuggets.webp",
    description: "Six chicken nuggets with a dipping sauce.",
    basePriceCents: 499,
    tags: [],
    optionGroups: [],
  },
  {
    slug: "mozzarella-sticks",
    name: "6 Pc Mozz Sticks",
    category: "Sides",
    imagePath: "/img/menu/plate/mozzarella-sticks.webp",
    description: "Six sticks, fried golden, with marinara on the side.",
    basePriceCents: 499,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: [],
  },
  {
    slug: "chicken-tenders",
    name: "3 Pc Tenders",
    category: "Sides",
    imagePath: "/img/menu/plate/chicken-tenders.webp",
    description: "Three breaded tenders, fried crisp, with a dipping sauce.",
    basePriceCents: 599,
    tags: [],
    optionGroups: [],
  },
  {
    slug: "falafel",
    name: "Falafel",
    category: "Sides",
    imagePath: "/img/menu/plate/falafel.webp",
    description: "Crispy chickpea patties seasoned with herbs and spices.",
    basePriceCents: 599,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: ["falafel-size"],
  },
  {
    slug: "chicken-tenders-6pc",
    name: "6 Pc Chicken Tenders",
    category: "Sides",
    imagePath: pending("chicken-tenders-6pc"),
    description: "Six breaded tenders with a dipping sauce.",
    basePriceCents: 999,
    tags: [],
    optionGroups: [],
  },

  // ------------------------------------------------ DESSERTS & SWEETS
  {
    slug: "cheese-cake",
    name: "Cheese Cake",
    category: "Desserts & Sweets",
    imagePath: pending("cheese-cake"),
    description: "A thick slice, cold from the fridge.",
    basePriceCents: 349,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: [],
  },
  {
    slug: "chocolate-cake",
    name: "Chocolate Cake",
    category: "Desserts & Sweets",
    imagePath: pending("chocolate-cake"),
    description: "Dark, rich and generous.",
    basePriceCents: 399,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: [],
  },
  {
    slug: "red-velvet-cake",
    name: "Red Velvet Cake",
    category: "Desserts & Sweets",
    imagePath: pending("red-velvet-cake"),
    description: "Red velvet with cream cheese frosting.",
    basePriceCents: 399,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: [],
  },
  {
    slug: "gulab-jamun",
    name: "Gulab Jamun",
    category: "Desserts & Sweets",
    imagePath: pending("gulab-jamun"),
    description: "Warm, syrup-soaked and worth the mess.",
    basePriceCents: 599,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: [],
  },
  {
    slug: "baklava",
    name: "Baklava",
    category: "Desserts & Sweets",
    imagePath: "/img/menu/plate/baklava.webp",
    description: "Layered filo, nuts and honey.",
    basePriceCents: 599,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: [],
  },

  // -------------------------------------------------------- BEVERAGES
  {
    slug: "water",
    name: "Water",
    category: "Beverages",
    imagePath: "/img/menu/extras/drink-water.svg",
    description: "Bottled water, cold.",
    basePriceCents: 199,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: [],
    // New Jersey exempts unflavoured bottled water; everything else here is
    // prepared food or a soft drink and is taxed.
    isTaxable: false,
  },
  {
    slug: "soda",
    name: "Soda",
    category: "Beverages",
    imagePath: "/img/menu/extras/drink-soda.svg",
    description: "Coke, Dr Pepper, Sprite, Sunkist and more — pick one.",
    basePriceCents: 199,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: ["soda-flavour"],
  },
  {
    slug: "snapple",
    name: "Snapple",
    category: "Beverages",
    imagePath: "/img/menu/extras/drink-snapple.svg",
    description: "Real brewed tea and real juice. Seven flavours.",
    // $3.99. The seed said $2.99 and the row in production said $1.99;
    // neither was the price being charged. See the a_can_you_can_see
    // migration, which corrected the row.
    basePriceCents: 399,
    tags: [{ kind: "veg", label: "Veggie" }],
    optionGroups: ["snapple-flavour"],
  },
];

// -------------------------------------------------- SAUCES, BY THE POT

/**
 * The six sauces at 75¢ a pot.
 *
 * Filed under Sides, because that is what they are: something you add to an
 * order. They had a section to themselves, which put six 75¢ items on the
 * same footing as the platters in the tab bar above the menu.
 */
const EXTRA_SAUCES: SeedMenuItem[] = SAUCES.map((sauce) => ({
  slug: `dip-${sauce.slug}`,
  /*
   * "White Sauce", not "White" — and the suffix is added HERE rather than in
   * SAUCES, which is the whole point.
   *
   * `sauce.name` is also the label on the sauce picker and on the homepage,
   * where it sits under a heading that already says Sauce; "White Sauce
   * Sauce" is not an improvement and neither is a picker that shouts. What
   * needed fixing is only the ITEM, because an item name is the one string
   * that has to stand up with nothing around it.
   *
   * The kitchen ticket is why. It prints `${quantity}x ${name}` and a chosen
   * sauce as `  - ${name}`, so a platter with white sauce and a pot of white
   * sauce used to come off the printer as:
   *
   *     1x Chicken over Rice
   *       - White
   *     1x White
   *
   * — two lines that differ by an indent and mean entirely different things,
   * on a ticket that already carries a `- White` under nearly every dish.
   * Now the last line reads `1x White Sauce` and answers for itself.
   */
  name: `${sauce.name} Sauce`,
  category: "Sides" as const,
  imagePath: `/img/menu/extras/dip-${sauce.slug}.svg`,
  description: sauce.description,
  basePriceCents: 75,
  tags:
    sauce.slug === "tahini" || sauce.slug === "green-sauce"
      ? [{ kind: "veg" as const, label: "Veggie" }]
      : [],
  optionGroups: [],
}));

MENU_ITEMS.push(...EXTRA_SAUCES);

/**
 * Slugs that are not on the printed menu under any name. Deactivated rather
 * than deleted, so order history that points at them still reads correctly.
 */
export const RETIRED_SLUGS = [
  "combo-over-rice",
  "kofta-kebab-over-rice",
  "4-pc-falafel",
  "philly-cheese-steak",
  "chicken-cheese-steak",
] as const;

/**
 * The handful shown on the homepage. Everything else lives on /menu — the
 * homepage is a taste, not a duplicate of the menu page.
 */
export const FEATURED_SLUGS = [
  "mix-platter",
  "chicken-over-rice",
  "chicken-gyro",
  "philly-cheesesteak",
] as const;
