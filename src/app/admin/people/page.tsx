import type { Metadata } from "next";
import Link from "next/link";
import "../../kuro.css";
import { loadPeople } from "@/lib/admin/people-data";
import { canOpenPeople, creatableRoles } from "@/lib/auth/people-policy";
import { NewLoginForm } from "@/components/admin/NewLoginForm";
import { LoginRow, type LoginSummary } from "@/components/admin/LoginRow";
import { STORES, storeBySlug } from "@/lib/stores";
import { notFound } from "next/navigation";

export const metadata: Metadata = {
  title: "Logins · Shahzad's Halal Food",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Who can get in.
 *
 * This screen is the answer to a gap that would have stopped the first night
 * dead: there was no way to make a manager or a shop login at all. The seed
 * makes one owner from environment variables and the dev script makes fake
 * ones, so the only route to a working kitchen tablet in production was
 * somebody holding the live database URL at a console — the exact operation
 * this project has worked hardest to avoid asking anyone to do.
 *
 * An owner sees managers and shop logins and may make either. A manager sees
 * shop logins and may make those — not another manager, and nothing that
 * touches an owner. Customers are not here at all; they are not logins, there
 * are thousands of them, and a back office that quietly becomes a customer
 * browser is how one turns into a data breach.
 */
export default async function PeoplePage() {
  const { actor, logins } = await loadPeople();

  // requireRole already shut out customers and staff. This is the narrower
  // question — a role that may open the back office but has nothing to do
  // here — and a 404 keeps it consistent with the rest of the area.
  if (!canOpenPeople(actor.role)) notFound();

  const rows: LoginSummary[] = logins.map((l) => ({
    id: l.id,
    name: l.name,
    email: l.email,
    phone: l.phone,
    role: l.role,
    shopName: l.storeSlug ? storeBySlug(l.storeSlug).name : null,
    disabledAt: l.disabledAt?.toISOString() ?? null,
    lastLoginAt: l.lastLoginAt?.toISOString() ?? null,
  }));

  const shops = STORES.map((s) => ({ slug: s.slug, name: s.name, phone: s.phone }));
  const working = rows.filter((r) => r.disabledAt === null);
  const shopLogins = working.filter((r) => r.role === "STAFF");

  return (
    <main className="mx-auto max-w-[860px] px-4 py-8">
      <header className="mb-6">
        <Link href="/admin" className="text-[14px] underline opacity-70">
          ← Manager area
        </Link>
        <h1 className="mt-2 text-[28px] font-bold leading-tight">Logins</h1>
        <p className="mt-1.5 text-[15px] opacity-70">
          {working.length === 0
            ? "Nothing here yet."
            : `${working.length} working · ${shopLogins.length} shop ${
                shopLogins.length === 1 ? "login" : "logins"
              }`}
        </p>
      </header>

      {/* The warning that matters most, and it is not about this screen —
          it is about the shop having no way in on the night it opens. */}
      {shopLogins.length === 0 && (
        <p
          className="mb-6 rounded-xl border p-4 text-[15px]"
          style={{ borderColor: "var(--accent)", background: "rgb(226 58 47 / 0.1)" }}
        >
          <b>No shop login exists yet.</b> Until one does, nobody can open the kitchen screen — so
          an order paid for at the counter would arrive with nothing to show it on. Make New
          Brunswick&rsquo;s before the first real order.
        </p>
      )}

      <section
        className="mb-8 rounded-xl border p-5"
        style={{ borderColor: "var(--line)" }}
      >
        <h2 className="mb-4 text-[18px] font-bold">Make a login</h2>
        <NewLoginForm shops={shops} canMakeManagers={creatableRoles(actor.role).includes("MANAGER")} />
      </section>

      <h2 className="mb-3 text-[18px] font-bold">
        {actor.role === "OWNER" ? "Managers and shop logins" : "Shop logins"}
      </h2>

      {rows.length === 0 ? (
        <p
          className="rounded-xl border p-8 text-center text-[16px] opacity-60"
          style={{ borderColor: "var(--line)" }}
        >
          None made yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <LoginRow key={r.id} login={r} />
          ))}
        </ul>
      )}

      <div
        className="mt-6 rounded-xl border p-4 text-[14px] opacity-75"
        style={{ borderColor: "var(--line)" }}
      >
        <p>
          <b>A shop login is shared.</b> One per shop, used by whoever is on shift, pinned to that
          shop&rsquo;s orders. That is deliberate — nobody is typing their own password into a
          tablet at one in the morning — but it does mean the password gets passed around and
          eventually written on something. When somebody leaves, give it a new one.
        </p>
        <p className="mt-2">
          <b>Your own login is not on this list.</b> Change your own password from your account,
          where proving the inbox proves it is you. That is also what stops the only owner account
          being switched off by accident.
        </p>
      </div>
    </main>
  );
}
