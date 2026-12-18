/**
 * The house sauces.
 *
 * Their own module rather than a corner of `menu-data.ts`, because the dish
 * picker needs their colours and it is a client component: importing them
 * from the seed file would ship nine hundred lines of menu text to every
 * browser to read six hex values. Everything else still imports them through
 * `menu-data`, which re-exports the lot.
 */

// ---------------------------------------------------------------- sauces

export type Sauce = {
  slug: string;
  name: string;
  color: string;
  ink: string;
  /** Heat, 0–5. */
  heat: number;
  description: string;
};

/** The six house sauces: free on platters and gyros, 75¢ on the side. */
export const SAUCES: Sauce[] = [
  {
    slug: "white-sauce",
    name: "White",
    color: "#f3eee2",
    ink: "#1b140f",
    heat: 0,
    description:
      "The legend. Cool, creamy and tangy — the one you drown the whole platter in.",
  },
  {
    slug: "hot-sauce",
    name: "Hot",
    color: "#d8321f",
    ink: "#fff",
    heat: 5,
    description:
      "Bright red, seriously spicy. A little goes a long way — respect the squeeze.",
  },
  {
    slug: "green-sauce",
    name: "Green",
    color: "#7eae47",
    ink: "#12200a",
    heat: 2,
    description:
      "Herby and zesty with a fresh chili kick. Made for chicken and falafel.",
  },
  {
    slug: "tahini",
    name: "Tahini",
    color: "#d8b07a",
    ink: "#1b140f",
    heat: 0,
    description: "Rich, nutty sesame. Silky on falafel, perfect on lamb.",
  },
  {
    slug: "bbq",
    name: "BBQ",
    color: "#6e2716",
    ink: "#fff",
    heat: 1,
    description: "Smoky and sweet. Unexpectedly great on a chicken and lamb gyro.",
  },
  {
    slug: "buffalo",
    name: "Buffalo",
    color: "#e8762a",
    ink: "#1b140f",
    heat: 3,
    description: "Buttery, vinegary heat. Tangy enough to wake you up at 2 AM.",
  },
];

/** The seven wing sauces printed under the WINGS heading. */
export const WING_SAUCES = [
  { slug: "hot", name: "Hot" },
  { slug: "buffalo", name: "Buffalo" },
  { slug: "bbq", name: "BBQ" },
  { slug: "lemon-pepper", name: "Lemon Pepper" },
  { slug: "sweet-thai-chilli", name: "Sweet Thai Chilli" },
  { slug: "mango-habanero", name: "Mango Habanero" },
  { slug: "hot-honey", name: "Hot Honey" },
] as const;

/**
 * The sauces a customer can put on a dish.
 *
 * BBQ is not one of them. The owner took it off the choosable list, so it is
 * filtered here rather than removed from `SAUCES`: it is still a sauce the
 * shop makes — it is one of the seven wing sauces and it is still sold as a
 * 75¢ pot — and deleting it from `SAUCES` would quietly retire that pot and
 * take it off the homepage as well.
 */
export const CHOOSABLE_SAUCES = SAUCES.filter((sauce) => sauce.slug !== "bbq");

/**
 * Slug to swatch, for anything that has to show a sauce as a colour rather
 * than a word.
 *
 * Built from `SAUCES` rather than written out again, so a sauce whose colour
 * changes on the homepage changes in the dish picker too. The keys are the
 * option slugs the menu seeds, which is what a picked option carries.
 */
export const SAUCE_SWATCHES: Record<string, { color: string; ink: string }> = Object.fromEntries(
  SAUCES.map((sauce) => [sauce.slug, { color: sauce.color, ink: sauce.ink }]),
);
