import { chooseStore, dismissStorePrompt } from "@/lib/store-actions";
import { fullAddress, STORES } from "@/lib/stores";

/**
 * The question, asked once, before anybody reads a price.
 *
 * It has to be asked rather than inferred. The three shops charge different
 * money — Chicken Over Rice is $12.99 in New Brunswick, $14.00 in Sayreville —
 * so a visitor who is never asked is quoted a stranger's prices and handed to
 * a kitchen forty minutes from them. Defaulting quietly is the behaviour this
 * replaces, not a fallback to be comfortable about.
 *
 * It says WHY, in one line. "Choose a location" is the kind of thing people
 * dismiss on reflex; "prices and what is on differ" is a reason to answer.
 *
 * Three forms and no JavaScript. Choosing re-renders the page without this,
 * which is also what closes it. "Not now" records only that they were asked:
 * they stay on the default shop and the header goes on saying so rather than
 * claiming they picked it.
 *
 * Shown on the pages where it changes something a customer is reading — the
 * homepage, the menu, a dish — and nowhere else. It is not on the manager, the
 * legal pages or an unsubscribe link, where it would be a question about
 * nothing.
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
        className="w-full max-w-[440px] rounded-t-3xl border-t p-6 pb-8 sm:rounded-3xl sm:border sm:pb-6"
        style={{
          borderColor: "var(--line-strong)",
          background: "var(--bg-panel)",
          boxShadow: "0 -30px 60px -20px #000",
        }}
      >
        <p className="kuro-label kuro-label-accent">Three shops</p>
        <h2 id="store-prompt-title" className="kuro-serif mt-3 text-[26px] leading-tight">
          Which one is yours?
        </h2>
        <p
          id="store-prompt-why"
          className="mt-2.5 text-[15px] leading-relaxed"
          style={{ color: "var(--muted)" }}
        >
          Prices and what&rsquo;s on differ between them, so the menu you see comes from the shop
          you pick. You can change it any time in the header.
        </p>

        <ul className="mt-5 flex flex-col gap-2">
          {STORES.map((store) => (
            <li key={store.slug}>
              <form action={chooseStore}>
                <input type="hidden" name="store" value={store.slug} />
                <button
                  type="submit"
                  className="flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-left"
                  style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.04)" }}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="size-[18px] shrink-0"
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="2"
                  >
                    <path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z" />
                    <circle cx="12" cy="10" r="2.5" />
                  </svg>
                  <span className="min-w-0 flex-1">
                    <span
                      className="block text-[16px] font-semibold"
                      style={{ color: "var(--ink)" }}
                    >
                      {store.name}
                    </span>
                    <span className="block text-[13px]" style={{ color: "var(--muted)" }}>
                      {fullAddress(store)}
                    </span>
                  </span>
                  <span aria-hidden="true" style={{ color: "var(--muted-dim)" }}>
                    →
                  </span>
                </button>
              </form>
            </li>
          ))}
        </ul>

        <form action={dismissStorePrompt} className="mt-4 flex justify-center">
          <button
            type="submit"
            className="px-3 py-2 text-[14px] underline underline-offset-4"
            style={{ color: "var(--muted-dim)" }}
          >
            Not now &mdash; show me New Brunswick
          </button>
        </form>
      </div>
    </div>
  );
}
