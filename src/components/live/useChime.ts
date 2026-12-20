"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The noise a new ticket makes.
 *
 * Synthesised rather than played from a file. A two-tone chime is a dozen
 * lines of Web Audio, and the alternative is shipping an mp3 that can 404,
 * arrive late on shop wifi, or be silently blocked — none of which anybody
 * would notice until the night nobody heard an order.
 *
 * **Browsers refuse to make noise until the page has been touched.** On a
 * tablet left on a counter that is normally fatal, and this is where the
 * PIN pays for itself a second time: whoever opens up taps six digits into
 * this very page every morning, which is exactly the gesture the browser
 * is waiting for. The context is created on that tap and stays usable all
 * shift.
 *
 * When there was no tap — a reload mid-service, the manager arriving by a
 * link — `blocked` comes back true and the screen offers a way to switch it
 * on. Nothing is ever silently muted: a kitchen that believes it has an
 * alert and does not is worse off than one that knows it has none.
 */

type Ctor = typeof AudioContext;

function audioCtor(): Ctor | null {
  if (typeof window === "undefined") return null;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext ??
    null
  );
}

export function useChime() {
  const context = useRef<AudioContext | null>(null);
  const [blocked, setBlocked] = useState(false);

  const ensure = useCallback((): AudioContext | null => {
    const Ctor = audioCtor();
    if (!Ctor) return null;
    context.current ??= new Ctor();

    if (context.current.state === "suspended") {
      // Only succeeds inside a gesture; harmless and ignored otherwise.
      void context.current.resume();
    }
    return context.current;
  }, []);

  /** Call from a click or tap to light it up. */
  const enable = useCallback(() => {
    const ctx = ensure();
    if (!ctx) return;
    void ctx.resume().then(() => setBlocked(ctx.state !== "running"));
  }, [ensure]);

  const ring = useCallback(() => {
    const ctx = ensure();
    if (!ctx) return;
    if (ctx.state !== "running") {
      setBlocked(true);
      return;
    }
    setBlocked((was) => (was ? false : was));

    /*
     * Two notes a fifth apart, twice. A single beep in a kitchen at one in
     * the morning — extractor on, radio on, fryer going — is a beep nobody
     * heard. It is deliberately not a long alarm either: this repeats on a
     * timer while anything is unaccepted, so each one only has to be
     * noticeable, not annoying.
     */
    const now = ctx.currentTime;
    for (const [at, hz] of [[0, 880], [0.18, 1318.5], [0.42, 880], [0.6, 1318.5]] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = hz;

      // Shaped rather than switched: a square-edged start and stop is the
      // click you hear on cheap tablet speakers.
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(0.25, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.17);

      osc.connect(gain).connect(ctx.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.2);
    }
  }, [ensure]);

  // Let the context go when the screen does.
  useEffect(() => {
    return () => {
      void context.current?.close();
      context.current = null;
    };
  }, []);

  return { ring, enable, blocked };
}
