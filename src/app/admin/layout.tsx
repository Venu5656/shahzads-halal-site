import "../kuro.css";
import { prisma } from "@/lib/db";
import { BACK_OFFICE_ROLES, requireRole } from "@/lib/auth/dal";
import { AdminNav, type NavGroup } from "@/components/admin/AdminNav";

export const dynamic = "force-dynamic";

/**
 * The manager area's shell.
 *
 * The side panel lives here rather than on each page so there is one list to
 * change, and so a new screen cannot quietly ship without a way to reach it.
 *
 * `requireRole` runs here too. It is NOT a replacement for the check on each
 * page — a layout in Next does not re-run on every navigation within it, so
 * trusting it alone would be a real hole — but it means a page added later
 * without its own guard is still behind a login rather than wide open.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole(BACK_OFFICE_ROLES, "/admin");

  // Badged, because a refund nobody has dealt with has a customer at the other
  // end of it. Counted in the shell so it shows on every screen, not just the
  // one you happen to be on.
  const refundsWaiting = await prisma.order.count({
    where: { refundRequestedAt: { not: null }, refundResolvedAt: null },
  });

  const groups: NavGroup[] = [
    {
      title: "Service",
      items: [
        { href: "/admin/orders", label: "Orders", hint: "The live queue, per shop" },
        { href: "/admin/refunds", label: "Refunds", hint: "Flagged by the shops", badge: refundsWaiting },
        { href: "/admin/dashboard", label: "Dashboard", hint: "Sales and takings" },
      ],
    },
    {
      title: "The menu",
      items: [
        { href: "/admin", label: "Menu", hint: "Prices and what's on" },
        { href: "/admin/offers", label: "Offers", hint: "What goes out, and when" },
        { href: "/admin/subscribers", label: "The list", hint: "Who hears from you" },
      ],
    },
    {
      title: "The shop",
      items: [
        { href: "/admin/people", label: "Shops", hint: "PINs, and who takes orders here" },
      ],
    },
  ];

  return (
    <div style={{ background: "var(--bg)", color: "var(--ink)", minHeight: "100vh" }}>
      <AdminNav groups={groups} userName={user.name} />
      {/* The rail is fixed on desktop, so the content is pushed clear of it. */}
      <div className="md:pl-[248px]">{children}</div>
    </div>
  );
}
