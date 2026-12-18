import type { Metadata } from "next";
import Link from "next/link";
import "../../kuro.css";
import { loadPeople } from "@/lib/admin/people-data";
import { canManagePeople, canSetKitchenPin } from "@/lib/auth/people-policy";
import { kitchenPinStatus } from "@/lib/auth/kitchen-pin";
import { NewLoginForm } from "@/components/admin/NewLoginForm";
import { LoginRow, type LoginSummary } from "@/components/admin/LoginRow";
import { KitchenPinCard, type PinStatus } from "@/components/admin/KitchenPinCard";
import { STORES } from "@/lib/stores";

export const metadata: Metadata = {
  title: "Logins · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Who can get in.
 *
 * Two halves, because the two things are not alike.
 *
 * **The kitchen PIN** is what the shop floor uses: six digits per shop,
 * tapped in before opening, logged off at close, the same PIN tomorrow as
 * today until somebody changes it. Changing it is also the only revocation
 * it needs — there is no account to switch off, no address to reset, and no
 * password to leak, because a tablet on a counter has none of those things.
 * A manager sets it, because a shop waiting on the owner to answer the
 * phone is a shop that cannot open.
 *
 * **A manager** is a person with their own account. The owner makes those,
 * and the owner is the only one who can — a manager making managers is how
 * a borrowed laptop becomes permanent. There is no password button here:
 * forgetting one is handled by the ordinary email reset, which proves the
 * inbox first.
 */
export default async function PeoplePage() {
  const { actor, logins } = await loadPeople();

  const mayManage = canManagePeople(actor.role);
  const mayPin = canSetKitchenPin(actor.role);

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
    };
  });

  const rows: LoginSummary[] = logins.map((l) => ({
    id: l.id,
    name: l.name,
    email: l.email,
    role: "MANAGER" as const,
    disabledAt: l.disabledAt?.toISOString() ?? null,
    lastLoginAt: l.lastLoginAt?.toISOString() ?? null,
  }));

  // The shops that are actually live on this system. A shop still handing
  // its customers to its own delivery page has no kitchen screen to open,
  // so a missing PIN there is not a problem worth shouting about.
  const liveWithoutPin = shops.filter((s) => s.takesOrdersHere && !s.isSet);

  return (
    <main className="mx-auto max-w-[860px] px-4 py-8">
      <header className="mb-6">
        <Link href="/admin" className="text-[14px] underline opacity-70">
          ← Manager area
        </Link>
        <h1 className="mt-2 text-[28px] font-bold leading-tight">Logins</h1>
        <p className="mt-1.5 text-[15px] opacity-70">
          The kitchen PIN for each shop, and who can open the back office.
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

      {mayPin && (
        <section className="mb-9">
          <h2 className="mb-1 text-[18px] font-bold">The kitchen PIN</h2>
          <p className="mb-3 text-[14px] opacity-65">
            Six digits per shop. Whoever is on shift taps it in before opening and taps log off at
            close — the same PIN each day until you change it.
          </p>
          <ul className="flex flex-col gap-3">
            {shops.map((s) => (
              <KitchenPinCard key={s.slug} shop={s} />
            ))}
          </ul>
        </section>
      )}

      {mayManage ? (
        <>
          <section className="mb-8 rounded-xl border p-5" style={{ borderColor: "var(--line)" }}>
            <h2 className="mb-1 text-[18px] font-bold">Add a manager</h2>
            <p className="mb-4 text-[14px] opacity-65">
              The whole back office: orders, refunds, takings, prices and the kitchen PINs.
            </p>
            <NewLoginForm />
          </section>

          <h2 className="mb-3 text-[18px] font-bold">Managers</h2>

          {rows.length === 0 ? (
            <p
              className="rounded-xl border p-8 text-center text-[16px] opacity-60"
              style={{ borderColor: "var(--line)" }}
            >
              None yet — it is just you.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {rows.map((r) => (
                <LoginRow key={r.id} login={r} />
              ))}
            </ul>
          )}
        </>
      ) : (
        <p
          className="rounded-xl border p-4 text-[14px] opacity-75"
          style={{ borderColor: "var(--line)" }}
        >
          Manager accounts are added by the owner. Ask him if somebody new needs the back office.
        </p>
      )}

      <div
        className="mt-6 rounded-xl border p-4 text-[14px] opacity-75"
        style={{ borderColor: "var(--line)" }}
      >
        <p>
          <b>Changing a PIN is how you revoke it.</b> If somebody who knew it has left, or it has
          been seen by the wrong person, set a new one — every tablet signed in at that shop is
          logged off the moment you save, and tonight&rsquo;s shift taps the new one in.
        </p>
        <p className="mt-2">
          <b>Your own login is not on this list.</b> Change your own password from{" "}
          <Link href="/forgot-password" className="underline">
            the password reset
          </Link>
          , where proving the inbox proves it is you. That is also what stops the only owner account
          being switched off by accident.
        </p>
      </div>
    </main>
  );
}
