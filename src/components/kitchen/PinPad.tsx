"use client";

import { useActionState, useState } from "react";
import { unlockKitchen } from "@/lib/orders/kitchen-door";
import { PIN_LENGTH } from "@/lib/auth/pin-policy";

export type ShopChoice = { slug: string; name: string };

/**
 * The six digits, before opening.
 *
 * Built as a keypad rather than a text box because of where it is used: a
 * tablet propped on a counter, tapped by somebody whose hands are full, in
 * a hurry, at an hour when nobody wants to find the right key on a software
 * keyboard. Big targets, no keyboard sliding up over the screen, and the
 * digits shown as filled dots so somebody at the counter cannot read them
 * off the glass.
 *
 * It submits itself on the sixth digit. There is no "enter" to miss, and
 * the one thing a person does here is tap six times.
 */
export function PinPad({ shops, defaultShop }: { shops: ShopChoice[]; defaultShop: string }) {
  const [state, action, pending] = useActionState(unlockKitchen, undefined);
  const [shop, setShop] = useState(defaultShop);
  const [pin, setPin] = useState("");

  const error = state && !state.ok ? state.error : null;

  /*
   * Submitted from here rather than from a button, by asking the form to
   * submit itself once the sixth digit lands. requestSubmit rather than
   * submit() so React's action still runs.
   */
  const push = (digit: string, form: HTMLFormElement | null) => {
    if (pending) return;
    const next = (pin + digit).slice(0, PIN_LENGTH);
    setPin(next);
    if (next.length === PIN_LENGTH) {
      // After the state update has been handed to React, so the hidden
      // input carries all six.
      queueMicrotask(() => form?.requestSubmit());
    }
  };

  return (
    <form
      action={action}
      onSubmit={() => setPin("")}
      className="mx-auto flex w-full max-w-[380px] flex-col items-center gap-6"
    >
      <input type="hidden" name="storeSlug" value={shop} />
      <input type="hidden" name="pin" value={pin} />

      {shops.length > 1 ? (
        <div className="w-full">
          <label
            htmlFor="kitchen-shop"
            className="text-[13px] font-bold uppercase tracking-[0.14em] text-muted"
          >
            Which shop
          </label>
          <select
            id="kitchen-shop"
            value={shop}
            onChange={(e) => {
              setShop(e.target.value);
              setPin("");
            }}
            className="mt-2 h-14 w-full rounded-2xl border border-line bg-ink px-4 text-[17px] text-cream outline-none focus:border-gold"
          >
            {shops.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="text-[17px] font-semibold">{shops[0]?.name}</p>
      )}

      {/* What has been tapped, as dots. Never the digits. */}
      <div className="flex gap-3" aria-live="polite" aria-label={`${pin.length} of ${PIN_LENGTH} digits`}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span
            key={i}
            className="size-3.5 rounded-full border transition-colors"
            style={{
              borderColor: i < pin.length ? "var(--accent)" : "var(--line-strong)",
              background: i < pin.length ? "var(--accent)" : "transparent",
            }}
          />
        ))}
      </div>

      {error ? (
        <p role="alert" className="text-center text-[15px] font-medium" style={{ color: "var(--accent)" }}>
          {error}
        </p>
      ) : (
        <p className="text-center text-[14px] opacity-60">
          {pending ? "Opening…" : "Tap the shop's PIN to start the day."}
        </p>
      )}

      <div className="grid w-full grid-cols-3 gap-3">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <Key key={d} label={d} onPress={(e) => push(d, e.currentTarget.form)} disabled={pending} />
        ))}

        <Key
          label="Clear"
          small
          onPress={() => setPin("")}
          disabled={pending || pin.length === 0}
        />
        <Key label="0" onPress={(e) => push("0", e.currentTarget.form)} disabled={pending} />
        <Key
          label="Back"
          small
          onPress={() => setPin((p) => p.slice(0, -1))}
          disabled={pending || pin.length === 0}
        />
      </div>
    </form>
  );
}

function Key({
  label,
  onPress,
  disabled,
  small,
}: {
  label: string;
  onPress: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  small?: boolean;
}) {
  return (
    <button
      // Never submit: the form submits itself on the sixth digit, and a
      // stray Enter on a keypad key would post a half-typed PIN and burn
      // one of the five tries.
      type="button"
      onClick={onPress}
      disabled={disabled}
      aria-label={label}
      className={`h-16 rounded-2xl border font-semibold transition-colors active:opacity-70 disabled:opacity-35 ${
        small ? "text-[14px]" : "text-[24px]"
      }`}
      style={{ borderColor: "var(--line-strong)", background: "var(--bg-panel, transparent)" }}
    >
      {label}
    </button>
  );
}
