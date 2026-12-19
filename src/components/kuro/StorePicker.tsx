import { chooseStore } from "@/lib/store-actions";
import { ClosingDetails } from "./ClosingDetails";
import { fullAddress, prettyPhone, STORES, type Store } from "@/lib/stores";

/**
 * Which shop you are ordering from.
 *
 * Sits beside "Order now" because that is the only place it means anything:
 * the button and the shop it points at should be read in one glance, and a
 * picker anywhere else on the page invites somebody to change it without
 * noticing what it changed. On a phone that is the line directly underneath,
 * which is near enough and leaves room to say "Ordering from New Brunswick"
 * in full rather than abbreviating it to a place name and an arrow.
 *
 * Built from <details> and three small forms, so it stays a server component
 * and works with no JavaScript.
 *
 * Closing it when a shop is chosen is the one job that needs a line of
 * script — see ClosingDetails for why re-rendering does not do it, and why
 * the no-JavaScript path still ends up closed.
 *
 * When nobody has chosen yet it is the shop this site was written around, and
 * it says "Ordering from" rather than anything that reads like a confirmed
 * decision — somebody in Paterson should see a prompt, not a statement.
 */
export function StorePicker({ store, chosen }: { store: Store; chosen: boolean }) {
  return (
    <ClosingDetails className="relative">
      <summary
        className="flex cursor-pointer list-none items-center gap-1.5 rounded-full border px-3 py-2 text-[12px] whitespace-nowrap [&::-webkit-details-marker]:hidden"
        style={{
          borderColor: chosen ? "var(--line)" : "var(--line-strong)",
          color: "var(--muted)",
        }}
        aria-label={`Ordering from ${store.name}. Change shop.`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-[13px] shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z" />
          <circle cx="12" cy="10" r="2.5" />
        </svg>
        <span>Ordering from</span>
        <strong className="font-semibold" style={{ color: "var(--ink)" }}>
          {store.name}
        </strong>
        <span aria-hidden="true" className="text-[9px] leading-none">
          ▾
        </span>
      </summary>

      <div
        className="absolute top-[calc(100%+10px)] left-0 z-50 w-full overflow-hidden rounded-2xl border shadow-[0_30px_60px_-20px_#000] md:right-0 md:left-auto md:w-[272px]"
        style={{ borderColor: "var(--line-strong)", background: "var(--bg-panel)" }}
      >
        <p
          className="kuro-label border-b px-4 py-3"
          style={{ borderColor: "var(--line)", color: "var(--muted-dim)" }}
        >
          Which shop?
        </p>

        <ul className="flex flex-col">
          {STORES.map((s) => {
            const here = s.slug === store.slug;
            return (
              <li key={s.slug} className="border-b last:border-b-0" style={{ borderColor: "var(--line)" }}>
                <form action={chooseStore}>
                  <input type="hidden" name="store" value={s.slug} />
                  <button
                    type="submit"
                    aria-current={here ? "true" : undefined}
                    className="flex w-full items-start gap-2.5 px-4 py-3 text-left"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-[3px] grid size-4 shrink-0 place-items-center rounded-full border text-[10px] leading-none"
                      style={{
                        borderColor: here ? "var(--accent)" : "var(--line-strong)",
                        color: "var(--accent)",
                      }}
                    >
                      {here ? "✓" : ""}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className="block text-[14.5px] font-semibold"
                        style={{ color: "var(--ink)" }}
                      >
                        {s.name}
                      </span>
                      <span className="block text-[12.5px]" style={{ color: "var(--muted)" }}>
                        {fullAddress(s)}
                      </span>
                      {s.phone ? (
                        <span
                          className="mt-0.5 block text-[12px]"
                          style={{ color: "var(--muted-dim)" }}
                        >
                          {prettyPhone(s.phone)}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      </div>
    </ClosingDetails>
  );
}
