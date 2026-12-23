"use client";

import { useActionState } from "react";
import { makePrinterKey, sendTestTicket } from "@/lib/admin/people";

/**
 * One shop's ticket printer, on the manager's screen.
 *
 * The reason this card exists is not the button. It is the line above it.
 *
 * A kitchen printer fails silently: it runs out of paper, or somebody
 * unplugs it to charge a phone, and absolutely nothing happens — no
 * error, no alert, just orders that quietly stop appearing on paper while
 * the screen carries on looking normal. Nobody notices until a customer
 * asks where their food is. So the printer is made to say "I am here"
 * every few seconds, and this card is where that gets read back.
 *
 * All the times are formatted on the server and passed in as strings.
 * Working them out here would render one thing on the server and another
 * in the browser a moment later, which React correctly calls a hydration
 * error and which would make a page about reliability flicker.
 */

export type PrinterState = {
  slug: string;
  name: string;
  /** A key exists, so a printer could be polling. */
  configured: boolean;
  /** "2 minutes ago", or null if it has never been heard from. */
  lastSeenLabel: string | null;
  /** Heard from recently enough to call it plugged in. */
  online: boolean;
  /**
   * Something posted here recently with the wrong key.
   *
   * The distinction that cost an hour the first night: a printer that is
   * reaching us but mistyped looks exactly like a printer that is not
   * reaching us, unless the screen says so.
   */
  wrongKeyLabel: string | null;
  /** The printer's own last complaint, already in English. */
  fault: string | null;
  waiting: number;
  failed: number;
};

export function PrinterCard({ printer }: { printer: PrinterState }) {
  const [state, action, pending] = useActionState(makePrinterKey, undefined);
  const [test, testAction, testing] = useActionState(sendTestTicket, undefined);

  return (
    <li className="rounded-2xl border p-4" style={{ borderColor: "var(--line)" }}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="text-[17px] font-bold">{printer.name}</h3>
        <Health printer={printer} />
      </div>

      {printer.fault && (
        <p
          className="mt-2.5 rounded-xl px-3 py-2 text-[14px] font-semibold"
          style={{ background: "rgb(226 58 47 / 0.12)" }}
        >
          {printer.fault}
        </p>
      )}

      {(printer.waiting > 0 || printer.failed > 0) && (
        <p className="mt-2 text-[13.5px] opacity-75">
          {printer.waiting > 0 && (
            <>
              {printer.waiting} ticket{printer.waiting === 1 ? "" : "s"} waiting to print
            </>
          )}
          {printer.waiting > 0 && printer.failed > 0 && " · "}
          {printer.failed > 0 && (
            <>
              {printer.failed} gave up — {printer.failed === 1 ? "that order was" : "those orders were"}{" "}
              never printed
            </>
          )}
        </p>
      )}

      {/* The key comes back once and is never readable again, so it is shown
          with everything needed to use it in the same breath. */}
      {state?.ok && state.key && (
        <div
          className="mt-3 rounded-xl border p-3.5"
          style={{ borderColor: "var(--accent)", background: "rgb(226 58 47 / 0.07)" }}
        >
          <p className="text-[14px] font-semibold">
            Type these into {state.shopName}&rsquo;s printer, then press Submit on the printer.
          </p>
          <p className="mt-2 text-[12.5px] opacity-70">
            Its settings page is at <b>Services &rsquo; Server Direct Print</b>. Open it by typing
            the printer&rsquo;s IP address into a browser on the shop&rsquo;s wifi.
          </p>

          <Field label="Server1 URL" value={state.url} />
          <Field label="ID" value={state.key} />

          <p className="mt-2.5 text-[12.5px] opacity-70">
            Leave <b>Interval</b> at 10, leave <b>Password</b> empty, and set{" "}
            <b>Server Direct Print</b> to Enable.
          </p>
          <p className="mt-2 text-[12.5px] font-semibold">
            This is the only time the ID is shown. If it is lost, generate another.
          </p>
        </div>
      )}

      {state && !state.ok && (
        <p role="alert" className="mt-2 text-[13.5px] font-semibold" style={{ color: "var(--accent)" }}>
          {state.error}
        </p>
      )}

      <form action={action} className="mt-3">
        <input type="hidden" name="storeSlug" value={printer.slug} />
        <button
          type="submit"
          disabled={pending}
          className="rounded-full border px-4 py-2 text-[13.5px] font-semibold disabled:opacity-50"
          style={{ borderColor: "var(--line-strong)" }}
        >
          {pending
            ? "Generating…"
            : printer.configured
              ? "Replace printer key"
              : "Set up the printer"}
        </button>
        {printer.configured && (
          <span className="ml-3 text-[12.5px] opacity-65">
            Replacing stops the current printer until the new ID is typed in.
          </span>
        )}
      </form>

      {printer.configured && (
        <form action={testAction} className="mt-2.5">
          <input type="hidden" name="storeSlug" value={printer.slug} />
          <button
            type="submit"
            disabled={testing}
            className="rounded-full border px-4 py-2 text-[13.5px] font-semibold disabled:opacity-50"
            style={{ borderColor: "var(--line-strong)" }}
          >
            {testing ? "Queuing…" : "Print a test ticket"}
          </button>
          {test && (
            <p
              className="mt-2 text-[13px] font-semibold"
              style={{ color: test.ok ? "var(--ink)" : "var(--accent)" }}
            >
              {test.ok ? test.notice : test.error}
            </p>
          )}
        </form>
      )}
    </li>
  );
}

/**
 * The one line somebody will actually read.
 *
 * Four states, because they need four different people to do four
 * different things: nobody has set this up, somebody typed the ID wrong,
 * the thing is unplugged, or it is fine.
 */
function Health({ printer }: { printer: PrinterState }) {
  if (!printer.configured) {
    return <Pill tone="idle">No printer set up</Pill>;
  }
  if (printer.wrongKeyLabel) {
    return <Pill tone="bad">A printer is reaching us with the wrong ID</Pill>;
  }
  if (!printer.lastSeenLabel) {
    return <Pill tone="warn">Waiting for the printer to check in</Pill>;
  }
  if (!printer.online) {
    return <Pill tone="bad">Silent since {printer.lastSeenLabel}</Pill>;
  }
  return <Pill tone="good">Connected · {printer.lastSeenLabel}</Pill>;
}

function Pill({ tone, children }: { tone: "good" | "warn" | "bad" | "idle"; children: React.ReactNode }) {
  const style = {
    good: { background: "rgb(46 160 67 / 0.15)", color: "var(--ink)" },
    warn: { background: "rgb(226 158 47 / 0.18)", color: "var(--ink)" },
    bad: { background: "rgb(226 58 47 / 0.15)", color: "var(--ink)" },
    idle: { background: "rgb(242 236 228 / 0.07)", color: "var(--muted)" },
  }[tone];

  return (
    <span className="rounded-full px-3 py-1 text-[12.5px] font-semibold" style={style}>
      {children}
    </span>
  );
}

/** A value to be copied off a laptop and typed into a printer. */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <label className="mt-2.5 block">
      <span className="block text-[12px] opacity-70">{label}</span>
      <input
        readOnly
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-[13.5px]"
        style={{ borderColor: "var(--line-strong)", background: "transparent" }}
      />
    </label>
  );
}
