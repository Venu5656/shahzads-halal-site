"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

/**
 * Which shop, and over what stretch of nights.
 *
 * The state lives in the URL rather than in this component, which is
 * what makes the rest of the page a server component with no client
 * data-fetching at all — and what makes "see the order history" able to
 * carry the same two choices across to a different page. It also means
 * the owner can bookmark "Paterson, last 7 days".
 *
 * Changing either one is a navigation, wrapped in a transition so the
 * numbers fade rather than flashing through an empty state.
 */

export type ShopOption = { slug: string; name: string };

export function DashboardFilters({
  shops,
  shop,
  period,
  extra,
}: {
  shops: ShopOption[];
  /** "" is All stores. */
  shop: string;
  period: string;
  /** Anything else on the page that must survive a filter change. */
  extra?: Record<string, string | undefined>;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();

  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries({ ...extra, ...patch })) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    // A filter change starts the list again, or page 3 of Paterson becomes
    // page 3 of New Brunswick and looks empty.
    next.delete("page");
    start(() => router.push(`?${next.toString()}`, { scroll: false }));
  };

  return (
    <div
      className="flex flex-wrap items-center gap-2.5 transition-opacity"
      style={{ opacity: pending ? 0.6 : 1 }}
    >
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
    </div>
  );
}

export function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="relative">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="appearance-none rounded-full border py-2.5 pr-9 pl-4 text-[14px] font-semibold"
        style={{ borderColor: "var(--line-strong)", background: "var(--bg-panel)", color: "var(--ink)" }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} style={{ background: "var(--bg-panel)" }}>
            {o.label}
          </option>
        ))}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        className="pointer-events-none absolute top-1/2 right-3.5 size-3.5 -translate-y-1/2"
        style={{ color: "var(--muted)" }}
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </label>
  );
}
