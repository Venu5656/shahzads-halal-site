"use client";

import { useActionState, useState } from "react";
import { FormAlert } from "@/components/ui/form";
import { changeKitchenPin } from "@/lib/admin/people";
import { PIN_LENGTH } from "@/lib/auth/pin-policy";

export type PinStatus = {
  slug: string;
  name: string;
  isSet: boolean;
  setAt: string | null;
  setByName: string | null;
  takesOrdersHere: boolean;
};

/**
 * One shop's kitchen PIN.
 *
 * The PIN is never shown back — it is not stored in a form that could be,
 * only as a scrypt hash — so this says when it last changed and who changed
 * it, which is what somebody actually asks. "What is the PIN?" has one
 * honest answer: set a new one and tell them.
 *
 * Typed in the clear rather than behind dots, deliberately: whoever sets it
 * has to pass it on to the people working tonight, and a PIN nobody can
 * read is a PIN nobody can use.
 */
export function KitchenPinCard({ shop }: { shop: PinStatus }) {
  const [state, action, pending] = useActionState(changeKitchenPin, undefined);
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");

  return (
    <li
      className="rounded-xl border p-4"
      style={{ borderColor: shop.isSet ? "var(--line-strong)" : "var(--accent)" }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[16px] font-semibold">
            {shop.name}
            {!shop.takesOrdersHere && (
              <span className="ml-2 rounded-full border px-2 py-0.5 text-[12px] font-normal opacity-70"
                style={{ borderColor: "var(--line-strong)" }}>
                not taking orders here yet
              </span>
            )}
          </p>
          <p className="mt-1 text-[13px] opacity-65">
            {shop.isSet ? (
              <>
                PIN set
                {shop.setAt &&
                  ` ${new Date(shop.setAt).toLocaleString("en-US", {
                    timeZone: "America/New_York",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}`}
                {shop.setByName && ` by ${shop.setByName}`}
              </>
            ) : (
              <span style={{ color: "var(--accent)" }}>
                No PIN yet — this shop cannot open its kitchen screen.
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            setPin("");
          }}
          className="flex-none rounded-lg border px-3 py-1.5 text-[13px] font-semibold"
          style={{ borderColor: "var(--line-strong)" }}
        >
          {open ? "Never mind" : shop.isSet ? "Change the PIN" : "Set a PIN"}
        </button>
      </div>

      {open && (
        <form action={action} className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="storeSlug" value={shop.slug} />
          <div className="min-w-[160px]">
            <label
              htmlFor={`pin-${shop.slug}`}
              className="text-[13px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              New PIN
            </label>
            <input
              id={`pin-${shop.slug}`}
              name="pin"
              // Digits on a phone keypad, and readable: see the note above.
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              maxLength={PIN_LENGTH}
              required
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))}
              className="mt-1.5 h-12 w-full rounded-xl border border-line bg-ink px-3 text-[20px] tracking-[0.35em] text-cream outline-none focus:border-gold"
            />
          </div>
          <button
            type="submit"
            disabled={pending || pin.length !== PIN_LENGTH}
            className="h-12 rounded-xl px-4 text-[14px] font-bold text-white disabled:opacity-50"
            style={{ background: "var(--accent)" }}
          >
            {pending ? "Saving…" : "Save it"}
          </button>
          <p className="w-full text-[13px] opacity-70">
            Six digits. Tell whoever is on shift — and know that any tablet signed in at{" "}
            {shop.name} is logged off the moment you save, which is what makes this the way to
            revoke a PIN somebody shouldn&rsquo;t have.
          </p>
        </form>
      )}

      {state ? (
        <div className="mt-3">
          {state.ok ? <FormAlert notice={state.notice} /> : <FormAlert error={state.error} />}
        </div>
      ) : null}
    </li>
  );
}
