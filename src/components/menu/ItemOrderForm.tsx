"use client";

import { useActionState, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { addToCart } from "@/lib/cart/actions";
import { formatCents } from "@/lib/money";
import { SAUCE_SWATCHES } from "@/lib/menu/sauces";
import {
  MAX_NOTE_LENGTH,
  MAX_QUANTITY,
  priceLine,
  type PricedItem,
} from "@/lib/menu/pricing";

/**
 * Choosing the options for one dish, and putting it in the basket.
 *
 * The running total is computed with `priceLine` — the same function the server
 * re-runs before it writes anything. Sharing it is the point: a preview built
 * from different arithmetic eventually disagrees with the real price, and the
 * customer finds out at checkout.
 *
 * Radio inputs where a group takes one choice and checkboxes where it takes
 * several, so the browser enforces the shape for free and the keyboard and
 * screen-reader behaviour is the native one. The server still checks, because
 * nothing arriving in a form is evidence of anything.
 */
export function ItemOrderForm({ item }: { item: PricedItem }) {
  const [state, action, pending] = useActionState(addToCart, undefined);
  // So the server action can send them back to the page they were reading,
  // with the basket panel open over it, instead of to /cart.
  const pathname = usePathname();
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");

  const ids = useMemo(() => [...chosen], [chosen]);
  const preview = useMemo(
    () => priceLine(item, ids, quantity, note || null),
    [item, ids, quantity, note],
  );

  // Which groups still need an answer, so the button can say so instead of the
  // customer pressing it and being told.
  const missing = preview.ok
    ? []
    : preview.problems
        .filter((p) => p.code === "too_few")
        .map((p) => p.message);

  function toggle(
    groupMax: number,
    groupOptionIds: string[],
    optionId: string,
  ) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (groupMax === 1) {
        // Single-choice: replace whatever else was picked in this group.
        for (const id of groupOptionIds) next.delete(id);
        next.add(optionId);
        return next;
      }
      if (next.has(optionId)) next.delete(optionId);
      else if (groupOptionIds.filter((id) => next.has(id)).length < groupMax)
        next.add(optionId);
      return next;
    });
  }

  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="slug" value={item.slug} />
      <input type="hidden" name="returnTo" value={pathname} />
      {ids.map((id) => (
        <input key={id} type="hidden" name="option" value={id} />
      ))}
      <input type="hidden" name="note" value={note} />
      <input type="hidden" name="quantity" value={quantity} />

      {item.optionGroups.map((group) => {
        const groupIds = group.options.map((o) => o.id);
        const pickedHere = groupIds.filter((id) => chosen.has(id)).length;
        const single = group.maxSelect === 1;
        // A cap equal to the number of options is not a cap. Sauces are like
        // this — the owner's rule is as many as you want — and "up to 5" on a
        // list of five reads as a restriction that is not there.
        const uncapped = group.maxSelect >= group.options.length;

        /*
         * A grid of photographs instead of a list of names, when the group
         * has pictures.
         *
         * Only the cans do. Ten flavours as full-width rows is about 520px
         * of scrolling on a phone to answer a question nobody is really
         * reading — by the time somebody is here they have decided they
         * want a drink and are recognising a brand, not discovering one.
         * You see maroon and know it is Dr Pepper before the word arrives.
         * Three across turns ten rows into four.
         *
         * `some`, not `every`: a group half-photographed should still show
         * its pictures rather than fall back to text for all of them, and a
         * tile with no photo keeps its name and simply has no picture.
         * Sauces, rice and sizes have none at all and stay the list they
         * should be — a sauce is a word, and the swatch beside it already
         * does what a photograph would.
         */
        const asGrid = group.options.some((o) => o.imagePath);

        return (
          <fieldset key={group.id} className="border-0 p-0">
            <legend className="mb-2 flex flex-wrap items-baseline gap-2">
              <span className="text-[17px] font-bold">{group.name}</span>
              <span className="text-[13px] opacity-60">
                {group.minSelect > 0 ? "Required" : "Optional"}
                {group.maxSelect > 1 &&
                  (uncapped
                    ? " · as many as you like"
                    : ` · up to ${group.maxSelect}`)}
                {group.maxSelect > 1 &&
                  pickedHere > 0 &&
                  ` · ${pickedHere} chosen`}
              </span>
            </legend>

            <div className={asGrid ? "grid grid-cols-3 gap-2" : "flex flex-col gap-1.5"}>
              {group.options.map((option) => {
                const on = chosen.has(option.id);
                const atMax = !single && !on && pickedHere >= group.maxSelect;
                const swatch = SAUCE_SWATCHES[option.slug];

                if (asGrid) {
                  return (
                    <label
                      key={option.id}
                      className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border px-1.5 pt-2.5 pb-2 text-center"
                      style={{
                        borderColor: on ? "var(--accent)" : "var(--line)",
                        background: on ? "rgb(226 58 47 / 0.08)" : "transparent",
                        opacity: atMax || !option.isAvailable ? 0.45 : 1,
                      }}
                    >
                      {/* The real control, kept rather than faked: the tile
                          is the affordance but a radio is what a keyboard
                          and a screen reader need, and `sr-only` leaves it
                          focusable. */}
                      <input
                        type={single ? "radio" : "checkbox"}
                        name={`group-${group.slug}`}
                        checked={on}
                        disabled={atMax || !option.isAvailable}
                        onChange={() => toggle(group.maxSelect, groupIds, option.id)}
                        className="sr-only"
                      />
                      {option.imagePath ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={option.imagePath}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          /*
                           * Height-constrained, because a drink is tall and
                           * thin and a square box would leave it tiny.
                           *
                           * The height was 88px, picked on the belief that
                           * the grid had to stay cheaper than the list it
                           * replaced. Measured on a 430px phone, that was
                           * not true and never had been: a text row is
                           * 57.6px of pitch, so ten of them come to 570px —
                           * and the grid at 88px came to 574px. It was
                           * buying nothing with the smaller picture.
                           *
                           * So the grid is not a way to save scrolling. It
                           * is a way to answer the question faster, and it
                           * only does that if the drink is recognisable.
                           * At 88px a Snapple bottle was drawn 31px wide —
                           * the aspect ratio is 142:400, far narrower than
                           * a can, so the same height makes a much smaller
                           * picture. 112px draws the bottle at 40px and a
                           * can at 62px, for 670px of grid: 100px more
                           * scrolling than the list, spent on the one
                           * thing the grid is for.
                           */
                          className="h-[112px] w-auto max-w-full object-contain"
                        />
                      ) : (
                        <span className="h-[88px]" aria-hidden="true" />
                      )}
                      <span className="text-[12.5px] leading-tight">{option.name}</span>
                      {option.priceCents > 0 && (
                        <span className="text-[12px] font-semibold opacity-80">
                          +{formatCents(option.priceCents)}
                        </span>
                      )}
                    </label>
                  );
                }

                return (
                  <label
                    key={option.id}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3.5 py-3"
                    style={{
                      borderColor: on ? "var(--accent)" : "var(--line)",
                      background: on ? "rgb(226 58 47 / 0.08)" : "transparent",
                      opacity: atMax || !option.isAvailable ? 0.45 : 1,
                    }}
                  >
                    <span className="flex items-center gap-3">
                      <input
                        type={single ? "radio" : "checkbox"}
                        name={`group-${group.slug}`}
                        checked={on}
                        disabled={atMax || !option.isAvailable}
                        onChange={() =>
                          toggle(group.maxSelect, groupIds, option.id)
                        }
                        className="h-5 w-5 accent-[var(--accent)]"
                      />
                      {/* A sauce is a colour before it is a word. The
                          homepage introduces them that way — six discs —
                          and somebody who learned "the white one" there
                          should not have to re-learn them as a list here. */}
                      {swatch ? (
                        <span
                          aria-hidden="true"
                          className="size-[18px] shrink-0 rounded-full"
                          style={{
                            background: swatch.color,
                            boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.25)",
                          }}
                        />
                      ) : null}
                      <span className="text-[16px]">{option.name}</span>
                    </span>
                    {option.priceCents > 0 && (
                      <span className="text-[15px] font-semibold opacity-80">
                        +{formatCents(option.priceCents)}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      })}

      <div className="flex flex-col gap-2">
        <label htmlFor="note" className="text-[17px] font-bold">
          Anything else?
        </label>
        <textarea
          id="note"
          rows={2}
          maxLength={MAX_NOTE_LENGTH}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="No onions, extra crispy…"
          className="rounded-lg border px-3.5 py-3 text-[16px]"
          style={{ borderColor: "var(--line)", background: "transparent" }}
        />
      </div>

      {/* The one control that has to be reachable at all times.
          Four option groups and a note put it a long way below the fold, on
          the phone and inside the dialog alike, and a customer who has
          finished choosing should never have to go looking for the way out.
          Sticky rather than fixed, so it belongs to this form and does not
          hover over the rest of the site. */}
      <div
        className="sticky bottom-0 z-10 -mx-2 flex flex-col gap-2.5 px-2 pt-3"
        style={{
          background:
            "linear-gradient(to top, var(--bg) 0%, var(--bg) 78%, rgb(10 9 8 / 0))",
          paddingBottom: "max(12px, env(safe-area-inset-bottom))",
        }}
      >
        {/* Why the button is dim, beside the dim button. These used to sit
            under it, which was under the fold on the one screen where the
            customer is looking for an explanation. */}
        {missing.length > 0 && (
          <p className="text-[13.5px]" style={{ color: "var(--muted)" }}>
            {missing.join(" ")}
          </p>
        )}

        {state && !state.ok && (
          <p
            role="alert"
            className="text-[14px] font-semibold"
            style={{ color: "var(--accent)" }}
          >
            {state.error}
          </p>
        )}

        <div className="flex items-center gap-3">
          <div
            className="flex items-center gap-1 rounded-lg border"
            style={{ borderColor: "var(--line-strong)" }}
          >
            <button
              type="button"
              aria-label="One fewer"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="px-4 py-3 text-[20px] font-bold"
            >
              −
            </button>
            <span
              className="min-w-[2ch] text-center text-[18px] font-bold"
              aria-live="polite"
            >
              {quantity}
            </span>
            <button
              type="button"
              aria-label="One more"
              onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))}
              className="px-4 py-3 text-[20px] font-bold"
            >
              +
            </button>
          </div>

          <button
            type="submit"
            disabled={pending || !preview.ok}
            className="flex-1 rounded-xl py-4 text-[17px] font-bold transition-opacity disabled:opacity-45"
            style={{ background: "var(--accent)", color: "#fff" }}
          >
            {pending
              ? "Adding…"
              : preview.ok
                ? `Add to basket · ${formatCents(preview.line.lineTotalCents)}`
                : "Add to basket"}
          </button>
        </div>
      </div>
    </form>
  );
}
