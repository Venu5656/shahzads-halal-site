/**
 * The three or four states, as a row of dots.
 *
 * Horizontal, because the stack of bordered cards this replaced spent a
 * whole screen saying three things, two of which had not happened yet. A
 * customer checking their phone outside the shop wants one glance: which dot
 * is lit, and how many are left.
 *
 * The line between the dots is filled only as far as the stage reached, so
 * the rail reads at a distance even for somebody who cannot make out the
 * labels underneath.
 */
export function StepRail({
  steps,
  stage,
}: {
  steps: readonly { key: string; short: string }[];
  /** Index of the current step. Everything below it is done. */
  stage: number;
}) {
  return (
    <ol className="flex items-start">
      {steps.map((step, i) => {
        const done = stage > i;
        const now = stage === i;
        const lit = done || now;
        return (
          <li key={step.key} className="flex min-w-0 flex-1 flex-col items-center gap-2">
            <div className="flex w-full items-center">
              {/* Half-rules either side of the dot, so the line runs
                  edge to edge without passing under it. */}
              <span
                aria-hidden="true"
                className="h-[2px] flex-1 rounded-full"
                style={{ background: i === 0 ? "transparent" : done || now ? "var(--accent)" : "var(--line)" }}
              />
              <span
                aria-hidden="true"
                className="mx-1.5 grid size-[18px] shrink-0 place-items-center rounded-full"
                style={{
                  background: lit ? "var(--accent)" : "transparent",
                  border: lit ? "none" : "2px solid var(--line-strong)",
                  boxShadow: now ? "0 0 0 5px rgb(226 58 47 / 0.18)" : undefined,
                }}
              >
                {done ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" className="size-[11px]">
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                ) : null}
              </span>
              <span
                aria-hidden="true"
                className="h-[2px] flex-1 rounded-full"
                style={{
                  background:
                    i === steps.length - 1 ? "transparent" : done ? "var(--accent)" : "var(--line)",
                }}
              />
            </div>
            <span
              className="px-1 text-center text-[11.5px] leading-tight"
              style={{ color: now ? "var(--accent)" : lit ? "var(--ink)" : "var(--muted-dim)" }}
            >
              {step.short}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
