"use client";

import { useEffect } from "react";
import { useLiveRefresh } from "./useLiveRefresh";
import { useChime } from "./useChime";
import type { QueuePulse } from "@/lib/orders/pulse";

/**
 * Keeps an order queue current, and keeps making a noise while work waits.
 *
 * Renders nothing at all on a normal night. That is the point — the screen
 * updating is not an event anybody should be told about, so there is no
 * spinner, no "last updated" clock and no toast. The tickets simply are
 * what they are.
 *
 * It only puts something on screen for the two things worth interrupting
 * somebody over, and both sit out of the way at the bottom:
 *
 *   * **the connection is gone** — a queue that looks fine and is twenty
 *     minutes stale is far worse than one that says so, and staff will
 *     trust whatever is in front of them
 *   * **the sound is blocked** — a kitchen that believes it has an alert
 *     and has not is the failure this whole feature exists to avoid
 *
 * `sound` is off for the manager. He is looking in on the night from the
 * back office, often with the shop's own tablet chiming ten feet away; a
 * second alarm on his laptop is noise, not information.
 */

/**
 * How often it repeats while anything sits unaccepted.
 *
 * One chime at one in the morning — extractor on, radio on, fryer going —
 * is a chime nobody heard, which is what the first version of this did.
 * Short enough to be insistent, long enough not to be an alarm somebody
 * goes looking for a way to silence. It stops the instant the last ticket
 * is accepted, so it can only nag while there is genuinely something to
 * nag about.
 */
const NAG_MS = 8_000;

export function LiveQueue({
  shop,
  version,
  waiting,
  intervalMs,
  sound = true,
}: {
  /** Which shop to watch. Omitted on the tablet, whose PIN session decides. */
  shop?: string;
  /**
   * The queue as the server drew it. Seeds the comparison so a ticket that
   * arrives between the page rendering and the first poll is not mistaken
   * for the normal state — see useLiveRefresh.
   */
  version: string;
  /**
   * Unaccepted tickets, counted from the ones ON SCREEN.
   *
   * This used to come from the poll, and that was the bug: accepting an
   * order re-renders the page at once, but the poll's idea of the count
   * was up to ten seconds behind — so the kitchen went on chiming into an
   * empty queue after the last ticket had been dealt with.
   *
   * Taking it from what the page actually rendered makes the two agree by
   * construction. Accept the last ticket and the noise stops in the same
   * breath, because the screen and the alarm are now reading the same
   * number.
   */
  waiting: number;
  intervalMs: number;
  sound?: boolean;
}) {
  const { ring, enable, blocked } = useChime();

  const endpoint = shop
    ? `/api/kitchen/pulse?shop=${encodeURIComponent(shop)}`
    : "/api/kitchen/pulse";

  const { healthy } = useLiveRefresh<QueuePulse>({
    endpoint,
    intervalMs,
    initialVersion: version,
  });

  /*
   * Ring at once, then keep ringing while anything is unaccepted.
   *
   * No "did the count go up?" test any more. "There is work waiting" is
   * the thing worth making a noise about, and it is true whether the
   * ticket arrived a second ago or has been ignored for five minutes —
   * which is exactly the case where a one-shot chime failed silently.
   */
  useEffect(() => {
    if (!sound || waiting <= 0 || intervalMs <= 0) return;
    ring();
    const timer = setInterval(ring, NAG_MS);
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
