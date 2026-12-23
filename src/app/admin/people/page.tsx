import type { Metadata } from "next";
import Link from "next/link";
import "../../kuro.css";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { kitchenPinStatus } from "@/lib/auth/kitchen-pin";
import { KitchenPinCard, type PinStatus } from "@/components/admin/KitchenPinCard";
import { PrinterCard, type PrinterState } from "@/components/admin/PrinterCard";
import { printerBoard } from "@/lib/printing/queue";
import { STORES } from "@/lib/stores";

export const metadata: Metadata = {
  title: "Shops · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * The shop floor's way in: six digits per shop.
 *
 * This screen used to manage back-office accounts as well — create a
 * manager, switch one off. The owner is the only person who opens the back
 * office, so all of that was machinery for a situation that does not
 * exist: a second account to forget the password to, a switch nobody would
 * ever throw, and a list with one row on it.
 *
 * What remains is the half that earns its place. The PIN is the only
 * credential anybody else in the business holds, it is shared by whoever
 * is on shift, and changing it is the only way to take it back.
 *
 * If a second person ever needs the back office — the other owner, most
 * likely — accounts come back then, built for what is actually wanted
 * rather than guessed at now.
 */
export default async function KitchenPinPage() {
  await requireRole(BACK_OFFICE_ROLES, "/admin/people");

  const pins = await kitchenPinStatus();
  const shops: PinStatus[] = STORES.map((s) => {
    const row = pins.find((p) => p.storeSlug === s.slug);
    return {
      slug: s.slug,
      name: s.name,
      isSet: row?.isSet ?? false,
      setAt: row?.setAt?.toISOString() ?? null,
      setByName: row?.setByName ?? null,
      takesOrdersHere: row?.takesOrdersHere ?? false,
      stripeReady: row?.stripeReady ?? false,
    };
  });

  /*
   * Only the shops that are live on this system. A shop still handing its
   * customers to its own delivery page has no kitchen screen to open, so
   * a missing PIN there is not a problem worth shouting about.
   */
  const liveWithoutPin = shops.filter((s) => s.takesOrdersHere && !s.isSet);

  const printers: PrinterState[] = await printerBoard(STORES);

  return (
    <main className="mx-auto max-w-[860px] px-4 py-8">
      <header className="mb-6">
        <Link href="/admin" className="text-[14px] underline opacity-70">
          ← Manager area
        </Link>
        <h1 className="mt-2 text-[28px] font-bold leading-tight">Shops</h1>
        <p className="mt-1.5 text-[15px] opacity-70">
          Each shop&rsquo;s kitchen PIN, and whether it takes its orders here or hands customers
          to its own DoorDash page. A shop needs both a PIN and a Stripe account before it can be
          switched on.
        </p>
      </header>

      {liveWithoutPin.length > 0 && (
        <p
          className="mb-6 rounded-xl border p-4 text-[15px]"
          style={{ borderColor: "var(--accent)", background: "rgb(226 58 47 / 0.1)" }}
        >
          <b>
            {liveWithoutPin.map((s) => s.name).join(" and ")}{" "}
            {liveWithoutPin.length === 1 ? "has" : "have"} no kitchen PIN.
          </b>{" "}
          That shop is taking orders but nobody there can open the kitchen screen — an order paid
          for at the counter would arrive with nothing to show it on. Set one before the first real
          order.
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {shops.map((s) => (
          <KitchenPinCard key={s.slug} shop={s} />
        ))}
      </ul>

      <h2 className="mt-9 text-[22px] font-bold">Ticket printers</h2>
      <p className="mt-1.5 mb-4 text-[15px] opacity-70">
        A ticket prints the moment the kitchen accepts an order. The printer asks this site for
        work every few seconds, so it keeps printing whether or not anybody is looking at the
        tablet — but it also means a printer that has been unplugged looks exactly like a quiet
        night. That is what the line beside each shop is for.
      </p>

      <ul className="flex flex-col gap-3">
        {printers.map((p) => (
          <PrinterCard key={p.slug} printer={p} />
        ))}
      </ul>

      <div
        className="mt-6 rounded-xl border p-4 text-[14px] opacity-75"
        style={{ borderColor: "var(--line)" }}
      >
        <p>
          <b>Changing the PIN is how you take it back.</b> If somebody who knew it has left, or it
          has been seen by the wrong person, set a new one — every tablet signed in at that shop is
          logged off the moment you save, and tonight&rsquo;s shift taps the new one in.
        </p>
        <p className="mt-2">
          <b>Your own password is not here.</b> Change it from{" "}
          <Link href="/forgot-password" className="underline">
            the password reset
          </Link>
          , where proving the inbox proves it is you.
        </p>
      </div>
    </main>
  );
}
