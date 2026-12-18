/**
 * The two row shapes an ordering screen needs besides the money.
 *
 * `OrderSummaryTable` next door owns the figures. These own everything
 * around them: the facts about an order that are not prices, and the row
 * that tells a customer a discount has actually taken.
 */

/**
 * The facts about an order that are not money: its number, which shop, when
 * it will be ready.
 *
 * Banded rather than ruled. A rule between every row of a short list draws
 * more lines than it separates things; alternating the ground does the same
 * job without adding anything to look at.
 */
export function DetailRows({ rows }: { rows: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="overflow-hidden rounded-2xl border" style={{ borderColor: "var(--line)" }}>
      {rows.map((row, i) => (
        <div
          key={row.label}
          className="flex items-baseline justify-between gap-5 px-4 py-3.5"
          style={{ background: i % 2 === 0 ? "rgb(242 236 228 / 0.035)" : "transparent" }}
        >
          <dt className="shrink-0 text-[14px]" style={{ color: "var(--muted)" }}>
            {row.label}
          </dt>
          <dd className="text-right text-[14.5px] font-semibold">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A row that announces something has been applied — the reward, in our case.
 *
 * The shape is borrowed from a promo-code field: what it is on the left, a
 * filled pill on the right saying it has taken. The pill is doing real work.
 * A discount a customer is not sure has applied is a discount they will ring
 * up about.
 */
export function AppliedRow({
  label,
  pill,
  on,
}: {
  label: React.ReactNode;
  pill: string;
  /** Applied now, or merely available. */
  on: boolean;
}) {
  return (
    <div
      className="flex items-center justify-between gap-3 rounded-2xl border py-2 pr-2 pl-4"
      style={{
        borderColor: on ? "var(--accent)" : "var(--line)",
        background: on ? "rgb(226 58 47 / 0.07)" : "rgb(242 236 228 / 0.03)",
      }}
    >
      <span className="min-w-0 text-[14px]" style={{ color: "var(--muted)" }}>
        {label}
      </span>
      <span
        className="shrink-0 rounded-full px-3.5 py-2 text-[12.5px] font-bold whitespace-nowrap"
        style={
          on
            ? { background: "var(--accent-ink)", color: "#fff" }
            : { background: "rgb(242 236 228 / 0.07)", color: "var(--muted)" }
        }
      >
        {pill}
      </span>
    </div>
  );
}
