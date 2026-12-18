import { describe, expect, it } from "vitest";
import {
  decideGuestSignup,
  GUEST_WINDOW_MS,
  MAX_GUEST_ACCOUNTS_PER_IP,
} from "@/lib/auth/login-policy";

/**
 * Rationing the one public endpoint that creates an account.
 *
 * The guest checkout cannot be put behind a challenge without defeating its
 * purpose, so this arithmetic is the whole of its abuse protection. It is
 * worth pinning exactly.
 */
describe("guest signups from one address", () => {
  const now = new Date("2026-12-17T20:00:00Z");
  const minutesAgo = (n: number) => new Date(now.getTime() - n * 60_000);

  it("lets a household through", () => {
    // Nobody real makes more than one, but a shared phone on a shared wifi
    // might make a few in an evening.
    expect(decideGuestSignup([], now).ok).toBe(true);
    expect(decideGuestSignup([minutesAgo(5), minutesAgo(2)], now).ok).toBe(true);
  });

  it("stops at the cap", () => {
    const recent = Array.from({ length: MAX_GUEST_ACCOUNTS_PER_IP }, (_, i) => minutesAgo(i + 1));
    const decision = decideGuestSignup(recent, now);
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.retryAfterSec).toBeGreaterThan(0);
  });

  it("forgets what has aged out of the window", () => {
    // A full hour of signups, all older than the window: not this hour's
    // problem, and the limit must not be permanent.
    const old = Array.from({ length: 50 }, (_, i) =>
      new Date(now.getTime() - GUEST_WINDOW_MS - i * 60_000),
    );
    expect(decideGuestSignup(old, now).ok).toBe(true);
  });

  it("frees up when the oldest in the window expires, not an hour from now", () => {
    // Six at once, 59 minutes ago: one minute of waiting, not sixty.
    const burst = Array.from({ length: MAX_GUEST_ACCOUNTS_PER_IP }, () => minutesAgo(59));
    const decision = decideGuestSignup(burst, now);
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.retryAfterSec).toBeLessThanOrEqual(61);
  });
});
