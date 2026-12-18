"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * The manager's side panel.
 *
 * Two groups, because the two halves of this job are not the same job.
 * **Service** is what has somebody waiting at the other end of it right now —
 * a ticket in the kitchen, a refund nobody has dealt with. **The menu** is the
 * slower work: prices, what is on, who gets the offers. Mixing them means the
 * urgent thing sits in a list next to a price editor.
 *
 * Service is first for that reason, and the refund count is a badge rather
 * than a page you have to open to discover there is work in it.
 *
 * **On a phone it is three bars opening the same rail.** It began as a row
 * of pills that scrolled sideways, which hides whatever does not fit — and
 * what did not fit was the second group entirely. Behind the button it is
 * the rail itself, slid in from the left over the page, rather than a panel
 * that pushes the work down: the same shape in both places, so the manager
 * is not learning two different navigations for one job.
 */

export type NavItem = {
  href: string;
  label: string;
  hint: string;
  badge?: number;
};

export type NavGroup = { title: string; items: NavItem[] };

export function AdminNav({ groups, userName }: { groups: NavGroup[]; userName: string }) {
  const pathname = usePathname();
  const panelId = useId();

  /*
   * Which page the menu was opened on, rather than a plain open/shut flag.
   *
   * It closes itself that way: the moment the path changes the comparison
   * stops matching, so the panel is never left hanging over the page it
   * just navigated to — including on the browser's back button, which an
   * onClick handler never sees. Derived rather than synchronised, so there
   * is no effect setting state after a render.
   */
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;
  const setOpen = (next: boolean) => setOpenedOn(next ? pathname : null);

  const isCurrent = (href: string) =>
    href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);

  const here =
    groups.flatMap((g) => g.items).find((i) => isCurrent(i.href))?.label ?? "Manager";

  return (
    <>
      {/* The bar a phone gets, in place of the rail. */}
      <div
        className="flex items-center gap-3 border-b px-4 py-3 md:hidden"
        style={{ borderColor: "var(--line)", background: "var(--bg-panel, var(--bg))" }}
      >
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? "Close the menu" : "Open the menu"}
          className="-ml-1 flex size-9 flex-none flex-col items-center justify-center gap-[5px] rounded-lg"
        >
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              aria-hidden="true"
              className="block h-[2px] rounded-full transition-all duration-200"
              style={{
                background: open ? "var(--ink)" : "var(--muted)",
                width: open && i === 1 ? "11px" : "19px",
              }}
            />
          ))}
        </button>

        <div className="min-w-0">
          <p className="kuro-label kuro-label-accent">Manager</p>
          <p className="mt-0.5 truncate text-[15px] font-semibold">{here}</p>
        </div>

        {/* Work waiting, visible with the menu shut. */}
        <UnreadBadge groups={groups} className="ml-auto" />
      </div>

      {/* The page behind it, dimmed and tappable to close. Only on a phone:
          at desktop width the rail is part of the furniture, not something
          laid over the work. */}
      {open && (
        <button
          type="button"
          aria-label="Close the menu"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 md:hidden"
          style={{ background: "rgb(8 7 6 / 0.6)" }}
        />
      )}

      <nav
        id={panelId}
        aria-label="Manager"
        className={`fixed inset-y-0 left-0 z-50 flex w-[272px] max-w-[84vw] flex-col gap-6 overflow-y-auto border-r px-5 py-6 transition-transform duration-200 md:z-auto md:w-[248px] md:max-w-none md:translate-x-0 md:gap-7 md:py-7 ${
          open ? "visible translate-x-0 shadow-[24px_0_60px_-30px_#000]" : "invisible -translate-x-full"
        } md:visible md:shadow-none`}
        style={{ borderColor: "var(--line)", background: "var(--bg-panel, var(--bg))" }}
      >
        {/* A way out that does not require reaching back to the bar behind
            the panel. */}
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close the menu"
          className="absolute top-4 right-4 grid size-8 place-items-center rounded-full border md:hidden"
          style={{ borderColor: "var(--line-strong)", color: "var(--muted)" }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="size-4">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        <div className="md:hidden">
          <p className="kuro-label kuro-label-accent">Manager</p>
          <p className="mt-2 text-[14px]" style={{ color: "var(--muted)" }}>
            {userName}
          </p>
        </div>

        <div className="hidden md:block">
          <p className="kuro-label kuro-label-accent">Manager</p>
          <p className="mt-2 text-[14px]" style={{ color: "var(--muted)" }}>
            {userName}
          </p>
        </div>

        {groups.map((group) => (
          <div key={group.title} className="flex flex-col gap-1">
            <p
              className="text-[12px] font-bold tracking-wider uppercase"
              style={{ color: "var(--muted-dim)" }}
            >
              {group.title}
            </p>

            {group.items.map((item) => {
              const current = isCurrent(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={current ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className="flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-[15px] font-semibold transition-colors"
                  style={{
                    background: current ? "rgb(226 58 47 / 0.14)" : "transparent",
                    color: current ? "var(--ink)" : "var(--muted)",
                    boxShadow: current ? "inset 2px 0 0 var(--accent)" : undefined,
                  }}
                >
                  <span>
                    {item.label}
                    <span
                      className="mt-0.5 block text-[12px] font-normal"
                      style={{ color: "var(--muted-dim)" }}
                    >
                      {item.hint}
                    </span>
                  </span>

                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className="flex-none rounded-full px-2 py-0.5 text-[12px] font-bold"
                      style={{ background: "var(--accent)", color: "#fff" }}
                    >
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}

        <div className="md:mt-auto">
          <Link href="/" className="text-[13px] underline" style={{ color: "var(--muted-dim)" }}>
            View the site
          </Link>
        </div>
      </nav>
    </>
  );
}

/** The refund count, where it can still be seen with the menu shut. */
function UnreadBadge({ groups, className }: { groups: NavGroup[]; className?: string }) {
  const waiting = groups
    .flatMap((g) => g.items)
    .reduce((sum, item) => sum + (item.badge ?? 0), 0);
  if (waiting === 0) return null;

  return (
    <span
      className={`flex-none rounded-full px-2.5 py-1 text-[12px] font-bold ${className ?? ""}`}
      style={{ background: "var(--accent)", color: "#fff" }}
    >
      {waiting} waiting
    </span>
  );
}
