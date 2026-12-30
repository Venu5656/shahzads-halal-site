/*
 * Turns the studio shots of each can into picker tiles.
 *
 * Run by hand when a drink is added or rephotographed, the same way
 * store-prices.mjs is — the output is committed, so nothing about a normal
 * build or deploy depends on this file.
 *
 * Three things happen to each photo, in this order, and the order matters:
 *
 *   key    — see below. It runs FIRST, while the can is still floating in a
 *            wide black margin, because the fill is seeded from the border
 *            and the border has to be backdrop. Trimming first made the
 *            bottle's own dark glass touch the edge, and the fill then ate
 *            straight up through the cola.
 *
 *   trim   — the sources are a can floating in a 1254px square of black, so
 *            the can itself is barely 40% of the frame. Cropping it away
 *            means the resize spends its pixels on the drink rather than on
 *            the backdrop, and the can reads at tile size. Done on the alpha
 *            channel now that the backdrop is transparent.
 *   The keying is what this script is really about. It is a FLOOD FILL
 *   inwards from the border, not "every
 *            dark pixel is background". The first version was the latter and
 *            it hollowed out the Mexican Coke: the cola inside a clear glass
 *            bottle is darker than the threshold, so the drink vanished and
 *            left an empty bottle with a label on it. Dark pixels that the
 *            can or bottle encloses are not backdrop, and only reachability
 *            from the edge can tell the two apart. The Snapple teas would
 *            have gone the same way.
 *   resize — 400px, which is 2x the largest the tile is ever drawn at. Ten of
 *            these load at once in the picker, so this is the number that
 *            decides whether the grid feels instant.
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const SIZE = 400;
/*
 * How dark a pixel has to be before the fill may cross it.
 *
 * Measured, not chosen, and measured twice — the first answer was wrong.
 *
 * The number has a failure at each end and the job is to sit between them:
 *
 *   too low   the studio backdrop is JPEG, not a flat 0, so the noise just
 *             above the threshold survives as a ragged black fringe down
 *             the side of the bottle. Plain on the Snapple teas at 1.
 *   too high  the fill walks through the dark glass and eats the drink. At
 *             28 the Mexican Coke came out an empty bottle with a label on
 *             it, because cola behind clear glass is darker than that.
 *
 * Sweeping both failures over the four most at-risk photos, as a share of
 * the opaque pixels left at 1:
 *
 *            1       2       4       6      10      16
 *   lemon    100%   98.1%   96.9%   96.5%   96.0%   95.6%
 *   peach    100%   98.2%   97.3%   96.9%   96.4%   96.1%
 *   mexcoke  100%   98.7%   97.5%   96.9%   92.5%   82.0%
 *
 * The teas just shed their fringe and flatten out. The Mexican Coke does
 * the same until 6 and then falls off a cliff; at 10 the bottom of the
 * bottle is visibly bitten away. So the safe band is 4 to 6, and 4 is the
 * one furthest from the damage while still clean.
 *
 * (An earlier version of this comment put the boundary at 1-2, from a
 * single pixel on the bottle's edge rather than from the sweep. 4 and 6
 * both leave that bottle whole, so that reading was not the binding one.)
 *
 * Overridable for the next photo that behaves differently: BLACK=6 node ...
 */
const BLACK = Number(process.env.BLACK ?? 4);

/** How far the soft edge reaches, so cans do not get a jagged outline. */
const FEATHER = 10;

const OUT = "public/img/menu/drinks";

/**
 * Option slug -> the photograph of it.
 *
 * Both pickers draw from this one map, and both write into one directory,
 * because an option slug is unique across the menu — there is no second
 * `peach-tea`. If that ever stops being true the tiles collide silently,
 * so the loop below refuses to write the same file twice.
 */
const DRINKS = {
  // soda-flavour — the cans and the glass bottles, all flat $1.99.
  coke: "89.jpg",
  "diet-coke": "88.jpg",
  sprite: "87.jpg",
  "ginger-ale": "90.jpg",
  "dr-pepper": "85.jpg",
  "sunkist-orange": "98.jpg",
  "cc-pineapple": "94.jpg",
  "brisk-lemon-iced-tea": "101.jpg",
  "palestina-cola": "86.jpg",
  "mexican-coke": "99.jpg",

  /*
   * snapple-flavour. Every one of these is dark tea or dark juice behind
   * clear PET, which is exactly the shape that broke the Mexican Coke: a
   * threshold that treats dark pixels as backdrop empties the bottle out.
   * They come through intact only because the fill is seeded from the
   * border and cannot reach the liquid.
   */
  "lemon-tea": "92.jpg",
  "peach-tea": "93.jpg",
  "raspberry-tea": "95.jpg",
  "mango-madness": "100.jpg",
  "kiwi-strawberry": "91.jpg",
  orangeade: "96.jpg",
  "snapple-apple": "97.jpg",
};

const srcDir = process.argv[2];
if (!srcDir) {
  console.error("usage: node scripts/drink-photos.mjs <directory-of-source-photos>");
  process.exit(1);
}

await mkdir(OUT, { recursive: true });

const written = new Set();

for (const [slug, file] of Object.entries(DRINKS)) {
  if (written.has(slug)) throw new Error(`two drinks claim the slug ${slug}`);
  written.add(slug);

  const input = await readFile(path.join(srcDir, file));

  const { data, info } = await sharp(input)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width: w, height: h, channels: ch } = info;
  const lum = (i) => Math.max(data[i], data[i + 1], data[i + 2]);

  /*
   * Flood fill the backdrop inwards from every edge pixel.
   *
   * A queue rather than recursion: these are 1254px squares before the
   * trim and a depth-first walk blows the stack on the first one.
   */
  const backdrop = new Uint8Array(w * h);
  const queue = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (backdrop[p]) return;
    if (lum(p * ch) > BLACK) return;
    backdrop[p] = 1;
    queue.push(p);
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  for (let qi = 0; qi < queue.length; qi++) {
    const p = queue[qi];
    const x = p % w, y = (p - x) / w;
    push(x - 1, y); push(x + 1, y); push(x, y - 1); push(x, y + 1);
  }

  for (let p = 0; p < w * h; p++) {
    const i = p * ch;
    if (backdrop[p]) {
      data[i + 3] = 0;
      continue;
    }
    /*
     * A soft edge on the pixels just inside the fill, or every can gets a
     * jagged outline where the studio lighting falls off. Only applied to
     * dark pixels that touch the backdrop, so nothing inside the drink is
     * made see-through.
     */
    const v = lum(i);
    if (v <= FEATHER) {
      const x = p % w, y = (p - x) / w;
      const touches =
        (x > 0 && backdrop[p - 1]) || (x < w - 1 && backdrop[p + 1]) ||
        (y > 0 && backdrop[p - w]) || (y < h - 1 && backdrop[p + w]);
      if (touches) data[i + 3] = Math.round((v / FEATHER) * 255);
    }
  }

  const out = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    // Now that the backdrop is gone, crop to what is left of the drink.
    .trim({ threshold: 1 })
    .resize({ width: SIZE, height: SIZE, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82, alphaQuality: 90, effort: 6 })
    .toBuffer();

  const meta = await sharp(out).metadata();
  await writeFile(path.join(OUT, `${slug}.webp`), out);
  console.log(
    `  ${slug.padEnd(22)} ${String(meta.width).padStart(3)}x${String(meta.height).padEnd(3)}  ${String(Math.round(out.length / 1024)).padStart(3)}KB`,
  );
}

console.log(`\n${Object.keys(DRINKS).length} tiles written to ${OUT}`);
