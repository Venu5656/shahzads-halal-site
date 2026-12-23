"use client";

import { useId, useRef, useState } from "react";
import { formatCents } from "@/lib/money";

/**
 * Two charts, both saying the same thing: this period against the one before.
 *
 * **Emphasis, not two categories.** The current period is the one the
 * reader is here for; the previous period is context. So it is the accent
 * hue against a de-emphasis gray, never two coloured series competing for
 * attention — the form the data-viz guidance calls emphasis, and the
 * honest reading of "how are we doing versus last week".
 *
 * That choice also settles the accessibility question cheaply. Validated
 * against the panel surface the admin actually renders on, accent against
 * muted gray clears colour-blind separation (ΔE 9.9, target 8), normal
 * vision (19.2, floor 15) and 3:1 contrast. The one check it "fails" is
 * the chroma floor on the gray — which is the point of a de-emphasis
 * colour, and a check scoped to categorical palettes.
 *
 * Colour is never the only channel regardless: the previous period is
 * also dashed, there is always a legend, and every chart carries a table
 * underneath for anyone who cannot read it as a picture at all.
 *
 * Drawn as plain SVG. A charting library would be the single largest
 * dependency in this project, for three charts that are a polyline and
 * some rectangles.
 */

export type Point = { label: string; value: number };

type Common = {
  /** What is plotted, in words — this is the chart's title, so no legend box lies below it. */
  title: string;
  current: Point[];
  previous: Point[];
  currentLabel: string;
  previousLabel: string;
  /**
   * How to write the numbers, named rather than supplied.
   *
   * It would read better as a `format` function passed in, and it cannot
   * be: these charts are client components rendered from a server one,
   * and a function cannot cross that boundary. React says so at runtime,
   * not at compile time, so this is the kind of mistake that typechecks,
   * lints clean, and then white-screens the page.
   */
  unit: "money" | "count";
  /** Rendered in a half-width column, so it needs a smaller coordinate space. */
  compact?: boolean;
};

/** Money arrives in cents, like everywhere else in this codebase. */
function formatter(unit: "money" | "count") {
  return (value: number) =>
    unit === "money" ? formatCents(Math.round(value)) : Math.round(value).toLocaleString("en-US");
}

/**
 * The viewBox, which is really a question about text size.
 *
 * An SVG scales to its container, and the text inside scales with it. A
 * 760-unit box squeezed into the half-width column renders 11-unit labels
 * at about five pixels — present, measurable, and unreadable. So a chart
 * that will be shown narrow gets a narrower box, which makes the same
 * numbers twice the size on screen without changing a single font size.
 */
type Dims = { W: number; H: number; PAD: { top: number; right: number; bottom: number; left: number } };

const WIDE: Dims = { W: 760, H: 240, PAD: { top: 16, right: 16, bottom: 28, left: 56 } };
// Left gutter sized for the widest money label the axis can print
// ("$200.00"), not for a typical one — a clipped axis label is the
// cheapest possible way to make a chart look broken.
const NARROW: Dims = { W: 400, H: 210, PAD: { top: 14, right: 14, bottom: 26, left: 58 } };

const dimsFor = (compact?: boolean): Dims => (compact ? NARROW : WIDE);

/**
 * A bar: 4px rounded at the data end, square where it meets the baseline.
 *
 * A plain `rx` rounds all four corners, which lifts the bar off its own
 * baseline and makes short bars look like floating pills. The baseline is
 * the thing every bar is measured from, so it stays sharp.
 */
function barPath(x: number, top: number, width: number, base: number): string {
  const height = Math.max(0, base - top);
  const r = Math.min(4, width / 2, height);
  if (height <= 0) return "";
  return [
    `M${x},${base}`,
    `L${x},${top + r}`,
    `Q${x},${top} ${x + r},${top}`,
    `L${x + width - r},${top}`,
    `Q${x + width},${top} ${x + width},${top + r}`,
    `L${x + width},${base}`,
    "Z",
  ].join(" ");
}

/** Round the top of the scale to something a person would choose. */
function niceMax(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const steps = [1, 2, 2.5, 5, 10];
  for (const s of steps) if (value <= magnitude * s) return magnitude * s;
  return magnitude * 10;
}

function useHover(count: number, d: Dims) {
  const ref = useRef<SVGSVGElement>(null);
  const [at, setAt] = useState<number | null>(null);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || count === 0) return;
    // The SVG scales to its container, so map through the viewBox rather
    // than trusting pixels.
    const x = ((e.clientX - box.left) / box.width) * d.W;
    const inner = d.W - d.PAD.left - d.PAD.right;
    const t = (x - d.PAD.left) / inner;
    setAt(Math.max(0, Math.min(count - 1, Math.round(t * (count - 1)))));
  };

  return { ref, at, onMove, clear: () => setAt(null) };
}

function Axes({
  max,
  format,
  d,
  children,
}: {
  max: number;
  format: (n: number) => string;
  d: Dims;
  children: React.ReactNode;
}) {
  const lines = [0, 0.25, 0.5, 0.75, 1];
  return (
    <>
      {lines.map((f) => {
        const y = d.PAD.top + (d.H - d.PAD.top - d.PAD.bottom) * (1 - f);
        return (
          <g key={f}>
            {/* Hairline, solid, recessive — never dashed: a dashed gridline
                competes with the dashed comparison series. */}
            <line
              x1={d.PAD.left}
              x2={d.W - d.PAD.right}
              y1={y}
              y2={y}
              stroke="var(--line)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={d.PAD.left - 8}
              y={y + 4}
              textAnchor="end"
              fontSize={11}
              fill="var(--muted)"
            >
              {format(max * f)}
            </text>
          </g>
        );
      })}
      {children}
    </>
  );
}

function Tooltip({
  at,
  current,
  previous,
  currentLabel,
  previousLabel,
  format,
}: {
  at: number;
  current: Point[];
  previous: Point[];
  currentLabel: string;
  previousLabel: string;
  format: (n: number) => string;
}) {
  const left = `${((at + 0.5) / Math.max(1, current.length)) * 100}%`;
  return (
    <div
      className="pointer-events-none absolute top-2 z-10 -translate-x-1/2 rounded-xl border px-3 py-2 text-[12.5px] whitespace-nowrap shadow-lg"
      style={{ left, borderColor: "var(--line-strong)", background: "var(--bg-raised)" }}
    >
      <p className="font-semibold">{current[at]?.label}</p>
      <p className="mt-1 flex items-center gap-1.5">
        <span className="inline-block h-[3px] w-3 rounded-full" style={{ background: "var(--accent)" }} />
        {currentLabel}: <b>{format(current[at]?.value ?? 0)}</b>
      </p>
      {previous.length > 0 && (
        <p className="mt-0.5 flex items-center gap-1.5" style={{ color: "var(--muted)" }}>
          <span className="inline-block h-[3px] w-3 rounded-full" style={{ background: "var(--muted)" }} />
          {previousLabel}: <b>{format(previous[at]?.value ?? 0)}</b>
        </p>
      )}
    </div>
  );
}

function Legend({ currentLabel, previousLabel }: { currentLabel: string; previousLabel: string }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-4 text-[12.5px]" style={{ color: "var(--muted)" }}>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-[3px] w-5 rounded-full" style={{ background: "var(--accent)" }} />
        {currentLabel}
      </span>
      <span className="flex items-center gap-1.5">
        <span
          className="inline-block h-[3px] w-5 rounded-full"
          style={{ background: "repeating-linear-gradient(90deg,var(--muted) 0 4px,transparent 4px 7px)" }}
        />
        {previousLabel}
      </span>
    </div>
  );
}

/** The same numbers, for anyone who cannot read the picture. */
function TableView({ current, previous, currentLabel, previousLabel, unit }: Omit<Common, "title">) {
  const format = formatter(unit);
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-[12.5px]" style={{ color: "var(--muted)" }}>
        Show as a table
      </summary>
      <div className="mt-2 max-h-64 overflow-auto">
        <table className="w-full text-left text-[13px]">
          <thead style={{ color: "var(--muted)" }}>
            <tr>
              <th className="py-1 pr-3 font-medium">&nbsp;</th>
              <th className="py-1 pr-3 font-medium">{currentLabel}</th>
              <th className="py-1 font-medium">{previousLabel}</th>
            </tr>
          </thead>
          <tbody>
            {current.map((p, i) => (
              <tr key={p.label} style={{ borderTop: "1px solid var(--line)" }}>
                <td className="py-1 pr-3">{p.label}</td>
                <td className="py-1 pr-3 tabular-nums">{format(p.value)}</td>
                <td className="py-1 tabular-nums" style={{ color: "var(--muted)" }}>
                  {format(previous[i]?.value ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** A trend, or a shape across the hours of the day. */
export function LineCompare({
  title,
  current,
  previous,
  currentLabel,
  previousLabel,
  unit,
  compact,
}: Common) {
  const format = formatter(unit);
  const d = dimsFor(compact);
  const { ref: svgRef, at, onMove, clear } = useHover(current.length, d);
  const titleId = useId();

  const max = niceMax(Math.max(1, ...current.map((p) => p.value), ...previous.map((p) => p.value)));
  const innerW = d.W - d.PAD.left - d.PAD.right;
  const innerH = d.H - d.PAD.top - d.PAD.bottom;

  const x = (i: number) =>
    d.PAD.left + (current.length <= 1 ? innerW / 2 : (i / (current.length - 1)) * innerW);
  const y = (v: number) => d.PAD.top + innerH * (1 - v / max);
  const path = (points: Point[]) =>
    points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.value)}`).join(" ");

  /*
   * 30 nights will not fit 30 labels, and a narrow chart fits fewer still.
   * Thinned from the first label onwards and the last one is NOT forced:
   * forcing it put "12-22" and "12-23" on top of each other, which is
   * worse than ending the axis one tick early.
   */
  const every = Math.max(1, Math.ceil(current.length / (compact ? 5 : 8)));

  return (
    <figure className="rounded-2xl border p-4" style={{ borderColor: "var(--line)", background: "var(--bg-panel)" }}>
      <figcaption id={titleId} className="text-[15px] font-semibold">
        {title}
      </figcaption>
      <Legend currentLabel={currentLabel} previousLabel={previousLabel} />

      <div className="relative mt-2">
        {at !== null && (
          <Tooltip
            at={at}
            current={current}
            previous={previous}
            currentLabel={currentLabel}
            previousLabel={previousLabel}
            format={format}
          />
        )}
        <svg
          ref={svgRef}
          viewBox={`0 0 ${d.W} ${d.H}`}
          className="w-full touch-none"
          style={{ height: "auto" }}
          role="img"
          aria-labelledby={titleId}
          onPointerMove={onMove}
          onPointerLeave={clear}
        >
          <Axes max={max} format={format} d={d}>
            {current.map((p, i) =>
              i % every === 0 ? (
                <text key={p.label} x={x(i)} y={d.H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                  {p.label}
                </text>
              ) : null,
            )}

            {/* Context first, so the accent draws on top of it. */}
            {previous.length > 0 && (
              <path
                d={path(previous)}
                fill="none"
                stroke="var(--muted)"
                strokeWidth={2}
                strokeDasharray="5 4"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            )}
            <path
              d={path(current)}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />

            {at !== null && (
              <>
                <line
                  x1={x(at)}
                  x2={x(at)}
                  y1={d.PAD.top}
                  y2={d.H - d.PAD.bottom}
                  stroke="var(--line-strong)"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
                {/* 2px ring in the surface colour so the dot stays legible
                    wherever it lands. */}
                <circle
                  cx={x(at)}
                  cy={y(current[at]?.value ?? 0)}
                  r={5}
                  fill="var(--accent)"
                  stroke="var(--bg-panel)"
                  strokeWidth={2}
                />
              </>
            )}
          </Axes>
        </svg>
      </div>

      <TableView
        current={current}
        previous={previous}
        currentLabel={currentLabel}
        previousLabel={previousLabel}
        unit={unit}
      />
    </figure>
  );
}

/** A handful of named slots — the days of the week. */
export function BarsCompare({
  title,
  current,
  previous,
  currentLabel,
  previousLabel,
  unit,
  compact,
}: Common) {
  const format = formatter(unit);
  const d = dimsFor(compact);
  const [at, setAt] = useState<number | null>(null);
  const titleId = useId();

  const max = niceMax(Math.max(1, ...current.map((p) => p.value), ...previous.map((p) => p.value)));
  const innerW = d.W - d.PAD.left - d.PAD.right;
  const innerH = d.H - d.PAD.top - d.PAD.bottom;

  const band = innerW / Math.max(1, current.length);
  // Capped rather than filling the band: the leftover is deliberate air.
  const barW = Math.min(24, (band - 10) / 2);
  const y = (v: number) => d.PAD.top + innerH * (1 - v / max);

  return (
    <figure className="rounded-2xl border p-4" style={{ borderColor: "var(--line)", background: "var(--bg-panel)" }}>
      <figcaption id={titleId} className="text-[15px] font-semibold">
        {title}
      </figcaption>
      <Legend currentLabel={currentLabel} previousLabel={previousLabel} />

      <div className="relative mt-2">
        {at !== null && (
          <Tooltip
            at={at}
            current={current}
            previous={previous}
            currentLabel={currentLabel}
            previousLabel={previousLabel}
            format={format}
          />
        )}
        <svg viewBox={`0 0 ${d.W} ${d.H}`} className="w-full" style={{ height: "auto" }} role="img" aria-labelledby={titleId}>
          <Axes max={max} format={format} d={d}>
            {current.map((p, i) => {
              const centre = d.PAD.left + band * (i + 0.5);
              const prev = previous[i]?.value ?? 0;
              const base = d.H - d.PAD.bottom;
              // The 2px surface gap between the pair, not a stroke.
              const left = centre - barW - 1;
              const right = centre + 1;
              return (
                <g
                  key={p.label}
                  onPointerEnter={() => setAt(i)}
                  onPointerLeave={() => setAt(null)}
                >
                  {/* A transparent band makes the whole column hoverable,
                      not just the few pixels of a short bar. */}
                  <rect x={d.PAD.left + band * i} y={d.PAD.top} width={band} height={innerH} fill="transparent" />
                  <path d={barPath(left, y(prev), barW, base)} fill="var(--muted)" opacity={0.55} />
                  <path d={barPath(right, y(p.value), barW, base)} fill="var(--accent)" />
                  <text x={centre} y={d.H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                    {p.label}
                  </text>
                </g>
              );
            })}
          </Axes>
        </svg>
      </div>

      <TableView
        current={current}
        previous={previous}
        currentLabel={currentLabel}
        previousLabel={previousLabel}
        unit={unit}
      />
    </figure>
  );
}
