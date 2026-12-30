"use client";

import { useActionState, useState } from "react";
import { saveOptionStock } from "@/lib/menu/actions";
import type { ManagedFlavourGroup } from "@/lib/menu/manage";

/**
 * Which flavours are in the fridge.
 *
 * Folded away like the words-and-photo editor rather than sitting open,
 * because only two dishes on the whole menu have flavours worth switching
 * and the other fifty-four should not pay for it in screen space. The
 * button says how many are off, so a closed row still admits there is
 * something to look at.
 *
 * One tap per flavour, no save. The same reasoning as the stock control
 * above it: this gets used standing at a fridge with one hand, and a
 * control that needs a second confirming tap is a control that gets used
 * once and then not at all.
 */
export function FlavourStock({ groups }: { groups: ManagedFlavourGroup[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveOptionStock, undefined);

  if (!groups.length) return null;

  const off = groups.flatMap((g) => g.options.filter((o) => !o.isAvailable));

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="text-[13px] underline underline-offset-4"
        style={{ color: off.length ? "var(--accent)" : "var(--muted)" }}
      >
        {open
          ? "Done"
          : off.length
            ? `Flavours — ${off.length} off`
            : "Flavours"}
      </button>

      {open ? (
        <div
          className="flex w-full flex-col gap-4 rounded-2xl border p-4 sm:w-[420px]"
          style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.03)" }}
        >
          {groups.map((group) => (
            <div key={group.id} className="flex flex-col gap-2">
              <span className="kuro-label" style={{ color: "var(--muted)" }}>
                {group.name}
              </span>

              {/* Said before anybody taps, not after. Switching a flavour off
                  reaches every dish showing the same group, which for the
                  sauces is most of the menu and for the drinks is nothing. */}
              {group.sharedWith > 0 ? (
                <p className="text-[12px]" style={{ color: "var(--accent)" }}>
                  Shared with {group.sharedWith} other{" "}
                  {group.sharedWith === 1 ? "dish" : "dishes"} — switching one off here
                  takes it off {group.sharedWith === 1 ? "that one" : "those"} too.
                </p>
              ) : null}

              <form action={action} className="flex flex-wrap gap-1.5">
                {group.options.map((option) => (
                  <button
                    key={option.id}
                    type="submit"
                    name="option"
                    value={`${option.id}:${option.isAvailable ? "off" : "on"}`}
                    disabled={pending}
                    aria-pressed={option.isAvailable}
                    title={
                      option.isAvailable
                        ? `Switch ${option.name} off`
                        : `Put ${option.name} back on`
                    }
                    className="rounded-full border px-3.5 py-2 text-[13px] font-semibold transition-colors disabled:opacity-50"
                    style={
                      option.isAvailable
                        ? {
                            borderColor: "var(--line-strong)",
                            background: "rgb(242 236 228 / 0.1)",
                            color: "var(--ink)",
                          }
                        : {
                            borderColor: "var(--accent)",
                            background: "rgb(226 58 47 / 0.16)",
                            color: "var(--muted)",
                            textDecoration: "line-through",
                          }
                    }
                  >
                    {option.name}
                  </button>
                ))}
              </form>
            </div>
          ))}

          <p className="text-[12px]" style={{ color: "var(--muted-dim)" }}>
            A flavour switched off disappears from the menu and cannot be
            ordered. It stays off until you switch it back — there is no timer,
            because a delivery is not a time anybody can name at 1 AM.
          </p>

          {state?.error ? (
            <p role="alert" className="text-[13px]" style={{ color: "var(--accent)" }}>
              {state.error}
            </p>
          ) : state?.notice ? (
            <p role="status" className="text-[13px]" style={{ color: "var(--muted)" }}>
              {state.notice}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
