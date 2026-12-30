"use client";

import { useActionState } from "react";
import { refreshTheMenu } from "@/lib/menu/actions";

/**
 * Re-read the menu from the database.
 *
 * Sits next to Log out rather than on a dish, because it is not about a
 * dish — it clears the whole cached menu at once.
 *
 * Nothing Shahzad does on this screen needs it: every price, name, photo
 * and sold-out switch already clears the cache on its way through. What it
 * is for is the other kind of write, the one that happens with the server
 * not looking — a migration, a script, somebody in psql. The database
 * changes and the site goes on serving what it last read, for up to an
 * hour, with nothing to indicate it.
 *
 * So the label says what it does rather than what is wrong, because the
 * person reaching for it already knows what is wrong: they have the real
 * menu in front of them and the site is showing something else.
 */
export function RefreshMenu() {
  const [state, action, pending] = useActionState(refreshTheMenu, undefined);

  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button
        type="submit"
        disabled={pending}
        className="rounded-full border px-5 py-3 text-[14px] font-semibold disabled:opacity-50"
        style={{ borderColor: "var(--line)", color: "var(--muted)" }}
      >
        {pending ? "Re-reading…" : "Refresh the menu"}
      </button>
      {/* aria-live, because the button's own label goes back to normal and
          a screen reader would otherwise get no confirmation that the one
          thing this button does has happened. */}
      <span className="text-[13px]" aria-live="polite">
        {state?.error ? (
          <span style={{ color: "var(--accent)" }}>{state.error}</span>
        ) : state?.notice ? (
          <span style={{ color: "var(--muted)" }}>{state.notice}</span>
        ) : null}
      </span>
    </form>
  );
}
