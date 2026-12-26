"use client";

import { useActionState } from "react";
import { formatCents } from "@/lib/money";
import { removeLine, setLineQuantity } from "@/lib/cart/actions";
import { MAX_QUANTITY } from "@/lib/menu/pricing";
import { cutoutShadow } from "@/lib/menu/images";

export type CartLineView = {
  id: string;
  name: string;
  /**
   * The section it came from.
   *
   * Not decoration, and originally the only thing that worked: the menu was
   * built from the printed board, which lists a gyro as just "Chicken", so a
   * basket line reading "Chicken · $9.99" could be the gyro, the platter or
   * the sandwich — and the customer only found out at the counter. The names
   * themselves say which they are now, so this is redundancy rather than the
   * sole answer. It stays: a basket is read in a hurry, and two signals cost
   * one line. The menu cards carry the section for the same reason.
   */
  categoryName: string;
  imagePath: string;
  quantity: number;
  note: string | null;
  options: string[];
  lineTotalCents: number | null;
  problems: string[];
};

/**
 * One line in the basket, as a card.
 *
 * The picture carries the row. This is a menu made of photographs and the
 * basket used to be the one screen that dropped them — a column of names and
 * numbers, which reads as a receipt when what somebody wants to do is check
 * they ordered the right thing.
 *
 * The quantity is two round buttons with the count between them. The count
 * keeps a fixed width so the + button does not shift sideways under a thumb
 * that is about to press it again — but it is written "1", not "01". The
 * padding was borrowed from a mockup and it reads as a product code.
 *
 * At one, the minus becomes a bin. Pressing minus on the last one does
 * remove the line — it always did — but a minus sign does not say so, and
 * finding out by doing it is a bad way to learn. Both are the same form
 * posting the same quantity; only the glyph changes.
 */
export function CartLineRow({ line }: { line: CartLineView }) {
  const [, quantityAction, changing] = useActionState(setLineQuantity, undefined);
  const [, removeAction, removing] = useActionState(removeLine, undefined);
  const broken = line.problems.length > 0;
  const last = line.quantity <= 1;

  return (
    <li
      className="flex gap-3.5 rounded-2xl border p-3.5"
      style={{
        borderColor: broken ? "var(--accent)" : "var(--line)",
        background: "rgb(242 236 228 / 0.035)",
      }}
    >
      <div
        className="grid size-[72px] shrink-0 place-items-center rounded-xl"
        style={{ background: "rgb(242 236 228 / 0.05)" }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={line.imagePath}
          alt=""
          loading="lazy"
          className={`size-full object-contain p-1 ${cutoutShadow(line.imagePath, "sm")}`}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <p
          className="text-[10.5px] leading-none font-bold tracking-[0.16em] uppercase"
          style={{ color: "var(--muted-dim)" }}
        >
          {line.categoryName}
        </p>
        <p className="mt-1.5 text-[16px] leading-tight font-semibold">{line.name}</p>

        {line.options.length > 0 && (
          <p className="mt-1 line-clamp-2 text-[13px] leading-snug" style={{ color: "var(--muted)" }}>
            {line.options.join(" · ")}
          </p>
        )}
        {line.note && (
          <p className="mt-1 line-clamp-1 text-[13px] italic" style={{ color: "var(--muted-dim)" }}>
            &ldquo;{line.note}&rdquo;
          </p>
        )}
        {broken && (
          <p className="mt-1.5 text-[13px] font-semibold" style={{ color: "var(--accent)" }}>
            {line.problems.join(" ")}
          </p>
        )}

        <div className="mt-2.5 flex items-end justify-between gap-3">
          <p className="text-[17px] font-bold tabular-nums">
            {line.lineTotalCents === null ? (
              <span style={{ color: "var(--muted)" }}>&mdash;</span>
            ) : (
              formatCents(line.lineTotalCents)
            )}
          </p>

          <div className="flex items-center gap-2.5">
            <form action={last ? removeAction : quantityAction}>
              <input type="hidden" name="lineId" value={line.id} />
              {!last && <input type="hidden" name="quantity" value={line.quantity - 1} />}
              <button
                type="submit"
                disabled={changing || removing}
                aria-label={last ? `Remove ${line.name}` : "One fewer"}
                className="grid size-9 place-items-center rounded-full border transition-colors disabled:opacity-40"
                style={{ borderColor: "var(--line-strong)", color: "var(--ink)" }}
              >
                {last ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="size-[17px]">
                    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                  </svg>
                ) : (
                  <span aria-hidden="true" className="text-[18px] leading-none font-bold">
                    −
                  </span>
                )}
              </button>
            </form>

            <span className="min-w-[2ch] text-center text-[16px] font-bold tabular-nums">
              {line.quantity}
            </span>

            <form action={quantityAction}>
              <input type="hidden" name="lineId" value={line.id} />
              <input type="hidden" name="quantity" value={line.quantity + 1} />
              <button
                type="submit"
                disabled={changing || line.quantity >= MAX_QUANTITY}
                aria-label="One more"
                className="grid size-9 place-items-center rounded-full transition-opacity disabled:opacity-40"
                style={{ background: "var(--accent-ink)", color: "#fff" }}
              >
                <span aria-hidden="true" className="text-[18px] leading-none font-bold">
                  +
                </span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </li>
  );
}
