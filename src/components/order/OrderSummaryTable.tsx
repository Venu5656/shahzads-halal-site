import { formatCents } from "@/lib/money";

export type SummaryFigures = {
  subtotalCents: number;
  /** The reward, already capped at the subtotal. */
  discountCents: number;
  /** Cents the shop absorbed to avoid a charge too small for Stripe. */
  goodwillCents: number;
  taxCents: number;
  totalCents: number;
  isFree: boolean;
};

/**
 * The money, itemised.
 *
 * One component for the basket panel, the basket page and the checkout rail,
 * so the three can never show a customer three different arithmetics for the
 * same food. Purely presentational — every number is handed to it by whoever
 * quoted the order on the server.
 *
 * The collection line has no money on it and is there on purpose. It is the
 * line that would say $6.00 on a delivery app, and the whole argument for
 * ordering here rather than through one is that it does not.
 */
export function OrderSummaryTable({
  figures,
  /**
   * What the bottom line is called. "Total amount" while a customer is
   * deciding, "Paid" once the money has moved — the same row either way, so
   * the receipt and the basket stay recognisably the same object.
   */
  totalLabel = "Total amount",
}: {
  figures: SummaryFigures;
  totalLabel?: string;
}) {
  return (
    <dl className="flex flex-col gap-2.5">
      <Row label="Order amount" value={formatCents(figures.subtotalCents)} />

      {figures.discountCents > 0 && (
        <Row label="Reward" value={`−${formatCents(figures.discountCents)}`} accent />
      )}

      {figures.goodwillCents > 0 && (
        <Row label="Rounded down" value={`−${formatCents(figures.goodwillCents)}`} accent />
      )}

      <Row label="Collection" value="Free" />
      <Row label="Sales tax" value={formatCents(figures.taxCents)} />

      <div
        className="mt-1.5 flex items-baseline justify-between gap-3 border-t pt-3.5"
        style={{ borderColor: "var(--line)" }}
      >
        <dt className="text-[15px] font-bold">{totalLabel}</dt>
        <dd
          className="text-[24px] leading-none font-bold tabular-nums"
          style={{ color: "var(--accent)" }}
        >
          {figures.isFree ? "Nothing" : formatCents(figures.totalCents)}
        </dd>
      </div>
    </dl>
  );
}

function Row({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-[14px]" style={{ color: "var(--muted)" }}>
        {label}
      </dt>
      <dd
        className="text-[14.5px] font-semibold tabular-nums"
        style={{ color: accent ? "var(--accent)" : "var(--ink)" }}
      >
        {value}
      </dd>
    </div>
  );
}
