import { chooseStoreAndMode, dismissStorePrompt } from "@/lib/store-actions";
import { fullAddress, STORES, DEFAULT_STORE } from "@/lib/stores";

/**
 * Two questions, one panel: which shop, and collecting or delivered.
 *
 * It has to ask rather than infer. The three shops charge different money —
 * Chicken Over Rice is $12.99 in New Brunswick, $14.00 in Sayreville — so a
 * visitor who is never asked is quoted a stranger's prices and handed to a
 * kitchen forty minutes away.
 *
 * The second question decides where they go next: collection is taken here,
 * end to end, and delivery hands straight over to that shop's own delivery
 * ordering page — the tap leaves the site. Asking it now rather than at the
 * basket means a delivery customer never builds a basket we cannot hand over.
 *
 * **Still works with no JavaScript**, which matters on a bad signal outside the
 * shop at 1am. The shop is a radio group; the two method buttons each submit
 * the same form with a different `mode`. So it is two taps and one round trip,
 * and nothing can be half-answered — the action writes both cookies or neither.
 */
export function StorePrompt() {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-6"
      style={{ background: "rgb(8 7 6 / 0.74)" }}
    >
      <div
        role="dialog"
        aria-labelledby="store-prompt-title"
        aria-describedby="store-prompt-why"
        className="w-full max-w-[460px] rounded-t-3xl border-t p-6 pb-8 sm:rounded-3xl sm:border sm:pb-6"
        style={{
          borderColor: "var(--line-strong)",
          background: "var(--bg-panel)",
          boxShadow: "0 -30px 60px -20px #000",
        }}
      >
        <p className="kuro-label kuro-label-accent">Two quick things</p>
        <h2 id="store-prompt-title" className="kuro-serif mt-3 text-[26px] leading-tight">
          Which shop, and how?
        </h2>
        <p
          id="store-prompt-why"
          className="mt-2.5 text-[15px] leading-relaxed"
          style={{ color: "var(--muted)" }}
        >
          Prices and what&rsquo;s on differ between the shops, so the menu comes from the one you
          pick. You can change both any time in the header.
        </p>

        <form action={chooseStoreAndMode} className="mt-5">
          <fieldset className="border-0 p-0">
            <legend className="sr-only">Which shop</legend>
            <ul className="flex flex-col gap-2">
              {STORES.map((store) => (
                <li key={store.slug}>
                  <label
                    className="flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3.5"
                    style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.04)" }}
                  >
                    <input
                      type="radio"
                      name="store"
                      value={store.slug}
                      // One is pre-selected so the method buttons are never
                      // pressed against an empty choice. It is the default shop,
                      // and the label below says which, so nothing is put in
                      // their mouth silently.
                      defaultChecked={store.slug === DEFAULT_STORE}
                      className="h-5 w-5 flex-none accent-[var(--accent)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] font-semibold" style={{ color: "var(--ink)" }}>
                        {store.name}
                      </span>
                      <span className="block text-[13px]" style={{ color: "var(--muted)" }}>
                        {fullAddress(store)}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>

          <p className="mt-5 text-[15px] font-semibold" style={{ color: "var(--ink)" }}>
            Collecting it, or having it delivered?
          </p>

          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              name="mode"
              value="takeout"
              className="flex-1 rounded-2xl px-4 py-4 text-[16px] font-bold"
              style={{ background: "var(--accent)", color: "#fff" }}
            >
              I&rsquo;ll collect it
            </button>
            <button
              type="submit"
              name="mode"
              value="delivery"
              className="flex-1 rounded-2xl border px-4 py-4 text-[16px] font-bold"
              style={{ borderColor: "var(--line-strong)", color: "var(--ink)" }}
            >
              Deliver it
              <span className="mt-0.5 block text-[12px] font-normal" style={{ color: "var(--muted)" }}>
                Opens our delivery ordering page
              </span>
            </button>
          </div>
        </form>

        <form action={dismissStorePrompt} className="mt-4 flex justify-center">
          <button
            type="submit"
            className="px-3 py-2 text-[14px] underline underline-offset-4"
            style={{ color: "var(--muted-dim)" }}
          >
            Just let me look at the menu
          </button>
        </form>
      </div>
    </div>
  );
}
