"use client";

import { useEffect, useRef, useState } from "react";
import { useLiveRefresh } from "./useLiveRefresh";
import { useChime } from "./useChime";
import type { QueuePulse } from "@/lib/orders/pulse";

/**
 * Keeps an order queue current, and makes a noise when work arrives.
 *
 * Renders nothing at all on a normal night. That is the point — the screen
 * updating is not an event anybody should be told about, so there is no
 * spinner, no "last updated" clock ticking in the corner, and no toast. The
 * tickets simply are what they are.
 *
 * It only puts something on screen for the two things worth interrupting
 * somebody over, and both sit out of the way at the bottom:
 *
 *   * **the connection is gone** — because a queue that looks fine and is
 *     twenty minutes stale is far worse than one that says so, and staff
 *     will trust whatever is in front of them
 *   * **the sound is blocked** — because a kitchen that believes it has an
 *     alert and has not is the failure this whole feature exists to avoid
 *
 * `sound` is off for the manager. He is looking in on the night from the
 * back office, often with the shop's own tablet chiming ten feet away; a
 * second alarm on his laptop is noise, not information.
 */
export function LiveQueue({
  shop,
  version,
  waiting: initialWaiting,
  intervalMs,
  sound = true,
}: {
  /** Which shop to watch. Omitted on the tablet, whose PIN session decides. */
  shop?: string;
  /**
   * The queue as the server drew it. Seeds the comparison so a ticket
   * that arrives between the page rendering and the first poll is not
   * mistaken for the normal state — see useLiveRefresh.
   */
  version: string;
  /** Unaccepted orders at render time, so the first chime is honest too. */
  waiting: number;
  intervalMs: number;
  sound?: boolean;
}) {
  const { ring, enable, blocked } = useChime();
  const [waiting, setWaiting] = useState(initialWaiting);
  const previous = useRef<number | null>(initialWaiting);

  const endpoint = shop
    ? `/api/kitchen/pulse?shop=${encodeURIComponent(shop)}`
    : "/api/kitchen/pulse";

  const { healthy } = useLiveRefresh<QueuePulse>({
    endpoint,
    intervalMs,
    initialVersion: version,
    onPulse: (pulse) => {
      const before = previous.current;
      previous.current = pulse.waiting;

      // Only when the count actually goes up. Marking an old ticket ready
      // moves the queue but is not a new order, and must not ring.
      if (sound && before !== null && pulse.waiting > before) ring();

      setWaiting((was) => (was === pulse.waiting ? was : pulse.waiting));
    },
  });

  /*
   * Keep saying it while anything sits unaccepted.
   *
   * One chime at one in the morning is a chime nobody heard. This stops by
   * itself the moment the last ticket is accepted, so it cannot become an
   * alarm somebody has to go and silence.
   */
  useEffect(() => {
    if (!sound || waiting <= 0 || intervalMs <= 0) return;
    const timer = setInterval(ring, 25_000);
    return () => clearInterval(timer);
  }, [sound, waiting, intervalMs, ring]);

  const showSoundPrompt = sound && blocked && waiting > 0;
  if (healthy && !showSoundPrompt) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center p-3">
      <div className="pointer-events-auto flex items-center gap-2">
        {!healthy && (
          <p
            role="status"
            className="rounded-full px-4 py-2 text-[13px] font-semibold text-white shadow-lg"
            style={{ background: "var(--accent)" }}
          >
            Not connected — new orders may be missing
          </p>
        )}
        {showSoundPrompt && (
          <button
            type="button"
            onClick={enable}
            className="rounded-full border px-4 py-2 text-[13px] font-semibold shadow-lg"
            style={{ borderColor: "var(--line-strong)", background: "var(--bg-panel)" }}
          >
            Turn the sound on
          </button>
        )}
      </div>
    </div>
  );
}
