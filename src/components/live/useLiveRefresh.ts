"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * Keeping a screen current without anybody noticing it happen.
 *
 * Three screens need this — the tablet on the counter, the manager's copy
 * of the queue, and the customer watching their order — and all three have
 * somebody's hands on them while it works. So the whole design is about
 * NOT being seen:
 *
 *  * **The poll is not the refresh.** Every few seconds this fetches a few
 *    bytes that say whether anything changed. Only on the rare tick where
 *    they differ does the page re-render. A screen that re-rendered every
 *    ten seconds regardless would flicker under somebody's hands all night
 *    for nothing.
 *
 *  * **router.refresh inside startTransition.** A transition tells React
 *    the update is not urgent: it keeps the current screen interactive and
 *    on-screen while the new one is fetched, shows no loading state, and
 *    swaps only the DOM that actually differs. Scroll position, focus, a
 *    half-typed name in a cancel box and an open confirm are all preserved,
 *    because the components are never unmounted. This is the single line
 *    that makes it invisible — without the transition React can suspend and
 *    the queue blinks.
 *
 *  * **Nothing re-renders on a quiet tick.** The last version lives in a
 *    ref, not in state, so a poll that finds nothing produces no render at
 *    all. `healthy` is only ever set when it actually flips.
 *
 *  * **It stops when the tab is hidden** and polls once immediately when it
 *    comes back, so a phone in a pocket costs nothing and is current the
 *    moment it is looked at.
 *
 * A 204 means "you have no business here any more" — a signed-out customer,
 * a tablet whose PIN session ended. Polling stops dead rather than
 * redirecting, because yanking somebody off the page they are standing in a
 * shop reading is the one failure worse than being out of date.
 */

/**
 * Whether what just came back differs from what the reader is looking at.
 *
 * Pure and exported so the rule has a test. It had a bug worth keeping a
 * test for: when `seen` starts as null — nothing known yet — the first
 * answer must NOT count as a change, because there is nothing to compare
 * it against. The mistake was leaving it null until the first poll, which
 * threw away every change made in the seconds after the page was drawn.
 */
export function shouldRefresh(seen: string | null, incoming: string): boolean {
  return seen !== null && seen !== incoming;
}

export type LiveState = {
  /** False once two polls in a row have failed — show it, quietly. */
  healthy: boolean;
};

export function useLiveRefresh<T extends { v: string }>({
  endpoint,
  intervalMs,
  initialVersion,
  onPulse,
}: {
  endpoint: string;
  /** Zero or less turns polling off entirely, which is how tests run. */
  intervalMs: number;
  /**
   * What was true when the server rendered this page.
   *
   * Without it the FIRST poll becomes the baseline, and anything that
   * happens in the gap between the page being drawn and that poll landing
   * is swallowed — the poll records the already-changed value as normal
   * and nothing ever looks different again.
   *
   * That gap is not an edge case, it is the common case: a customer lands
   * on their order page the instant they have paid, and the kitchen
   * accepts seconds later. Seeded from the server, the first poll compares
   * against what the reader is actually looking at.
   */
  initialVersion?: string;
  /** Called with every successful poll, changed or not. */
  onPulse?: (pulse: T, changed: boolean) => void;
}): LiveState {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [healthy, setHealthy] = useState(true);

  // Kept in refs so that a tick which changes nothing renders nothing.
  // Seeded with the server's answer; see initialVersion above.
  const lastVersion = useRef<string | null>(initialVersion ?? null);

  /*
   * The callback, kept current without restarting the timer.
   *
   * Written in an effect rather than during render — a ref assignment in
   * the render body is a side effect, and React Compiler rejects it. The
   * timer closes over the ref, so a parent re-rendering with a new
   * function identity never tears down and re-schedules the poll.
   */
  const onPulseRef = useRef(onPulse);
  useEffect(() => {
    onPulseRef.current = onPulse;
  });

  useEffect(() => {
    if (intervalMs <= 0) return;

    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (ms: number) => {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(tick, ms);
    };

    async function tick() {
      if (stopped) return;

      // Asleep in a pocket. Come back when somebody looks at it.
      if (typeof document !== "undefined" && document.hidden) {
        schedule(intervalMs);
        return;
      }

      try {
        const response = await fetch(endpoint, { cache: "no-store" });

        // Not ours to poll any more. Leave the screen exactly as it is.
        if (response.status === 204) {
          stopped = true;
          return;
        }
        if (!response.ok) throw new Error(String(response.status));

        const pulse = (await response.json()) as T;
        failures = 0;
        setHealthy((was) => (was ? was : true));

        const changed = shouldRefresh(lastVersion.current, pulse.v);
        lastVersion.current = pulse.v;

        onPulseRef.current?.(pulse, changed);

        // The whole point: re-render only when there is something to show.
        if (changed) startTransition(() => router.refresh());
      } catch {
        failures += 1;
        // One miss is a blip on shop wifi and not worth a banner. Two in a
        // row is worth saying out loud, because a screen that looks fine
        // and is twenty minutes stale is worse than one that admits it.
        if (failures >= 2) setHealthy((was) => (was ? false : was));
      } finally {
        if (!stopped) {
          schedule(failures > 0 ? Math.min(intervalMs * 2 ** failures, 60_000) : intervalMs);
        }
      }
    }

    const onVisible = () => {
      if (!document.hidden && !stopped) schedule(0);
    };
    document.addEventListener("visibilitychange", onVisible);

    schedule(intervalMs);

    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [endpoint, intervalMs, router]);

  return { healthy };
}
