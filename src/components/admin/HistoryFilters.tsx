"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Select, type ShopOption } from "./DashboardFilters";
import { HISTORY_STATUSES, statusLabel } from "@/lib/admin/history";

/**
 * Shop, nights, status, and a search box.
 *
 * The search is a form rather than a keystroke listener on purpose. Every
 * keystroke would be a database query and a navigation, and the thing
 * being typed is usually pasted whole — an order number read off a
 * receipt, or a name spelled out over the phone. Enter is the gesture.
 *
 * Everything else lives in the URL, so the filters survive a refresh,
 * come back with the browser's back button, and can be bookmarked.
 */
export function HistoryFilters({
  shops,
  shop,
  period,
  status,
  search,
  exportHref,
}: {
  shops: ShopOption[];
  shop: string;
  period: string;
  status: string;
  search: string;
  exportHref: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [typed, setTyped] = useState(search);

  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    // Any change restarts the list; page 3 of a new filter is usually empty.
    next.delete("page");
    start(() => router.push(`?${next.toString()}`, { scroll: false }));
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5 transition-opacity" style={{ opacity: pending ? 0.6 : 1 }}>
      <Select
        label="Shop"
        value={shop}
        onChange={(v) => go({ shop: v })}
        options={[{ value: "", label: "All stores" }, ...shops.map((s) => ({ value: s.slug, label: s.name }))]}
      />
      <Select
        label="Period"
        value={period}
        onChange={(v) => go({ period: v })}
        options={[
          { value: "today", label: "Today" },
          { value: "yesterday", label: "Yesterday" },
          { value: "last7", label: "Last 7 days" },
          { value: "last30", label: "Last 30 days" },
        ]}
      />
      <Select
        label="Status"
        value={status}
        onChange={(v) => go({ status: v })}
        options={[
          { value: "", label: "Any status" },
          ...HISTORY_STATUSES.map((s) => ({ value: s, label: statusLabel(s) })),
        ]}
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          go({ q: typed.trim() });
        }}
        className="flex items-center gap-2"
      >
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="Order number, name, phone…"
          aria-label="Search orders"
          className="w-[15rem] rounded-full border px-4 py-2.5 text-[14px]"
          style={{ borderColor: "var(--line-strong)", background: "var(--bg-panel)" }}
        />
        <button
          type="submit"
          className="rounded-full border px-4 py-2.5 text-[14px] font-semibold"
          style={{ borderColor: "var(--line-strong)" }}
        >
          Search
        </button>
        {search && (
          <button
            type="button"
            onClick={() => {
              setTyped("");
              go({ q: "" });
            }}
            className="text-[13.5px] underline"
            style={{ color: "var(--muted)" }}
          >
            Clear
          </button>
        )}
      </form>

      <a
        href={exportHref}
        className="rounded-full border px-4 py-2.5 text-[14px] font-semibold"
        style={{ borderColor: "var(--line-strong)" }}
      >
        Download CSV
      </a>
    </div>
  );
}
