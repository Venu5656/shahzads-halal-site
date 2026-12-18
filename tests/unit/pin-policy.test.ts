import { describe, expect, it } from "vitest";
import {
  decidePinAttempt,
  MAX_PIN_ATTEMPTS,
  PIN_LENGTH,
  PIN_LOCKOUT_MS,
  pinLockoutMessage,
  pinProblem,
} from "@/lib/auth/pin-policy";

/**
 * The six digits the shop taps in.
 *
 * Six digits is a hundred thousand possibilities, which is nothing — so the
 * rate limit, not the length, is what makes this safe. These tests are
 * mostly about the limit, and about refusing the PINs people actually pick.
 */

const minutesAgo = (n: number) => new Date(Date.now() - n * 60 * 1000);

describe("what counts as a PIN", () => {
  it("accepts six ordinary digits", () => {
    expect(pinProblem("481902")).toBeNull();
    expect(pinProblem("730514")).toBeNull();
  });

  it("insists on exactly six", () => {
    expect(pinProblem("12345")).toMatch(/exactly 6/i);
    expect(pinProblem("1234567")).toMatch(/exactly 6/i);
    expect(pinProblem("")).toMatch(/six|6/i);
  });

  it("refuses anything that is not digits", () => {
    expect(pinProblem("12a456")).toMatch(/digits/i);
    expect(pinProblem("1234 6")).toMatch(/digits/i);
    expect(pinProblem("-12345")).toMatch(/digits/i);
  });

  /*
   * A shop PIN is typed in front of customers all day. Somebody will watch
   * it being entered, so the ones that can be guessed from a glance at the
   * keypad are worth refusing outright.
   */
  it("refuses the obvious ones", () => {
    for (const pin of ["000000", "111111", "123456", "654321", "121212", "123123"]) {
      expect(pinProblem(pin), pin).toMatch(/too easy/i);
    }
  });

  it("refuses runs that are not in the hardcoded list", () => {
    expect(pinProblem("234567")).toMatch(/too easy/i);
    expect(pinProblem("456789")).toMatch(/too easy/i);
    expect(pinProblem("876543")).toMatch(/too easy/i);
  });

  it("does not refuse a PIN that merely contains a run", () => {
    expect(pinProblem("912345")).toBeNull();
    expect(pinProblem("123459")).toBeNull();
  });

  it("agrees with PIN_LENGTH", () => {
    expect(pinProblem("9".repeat(PIN_LENGTH - 1))).not.toBeNull();
    expect("481902").toHaveLength(PIN_LENGTH);
  });
});

describe("how many wrong tries a shop gets", () => {
  it("allows the first try when nothing has gone wrong", () => {
    expect(decidePinAttempt([])).toEqual({ ok: true });
  });

  it(`allows up to ${MAX_PIN_ATTEMPTS - 1} recent failures and then stops`, () => {
    const almost = Array.from({ length: MAX_PIN_ATTEMPTS - 1 }, () => minutesAgo(1));
    expect(decidePinAttempt(almost).ok).toBe(true);

    const enough = Array.from({ length: MAX_PIN_ATTEMPTS }, () => minutesAgo(1));
    expect(decidePinAttempt(enough).ok).toBe(false);
  });

  it("says how long is left, and it is within the lockout window", () => {
    const failures = Array.from({ length: MAX_PIN_ATTEMPTS }, () => minutesAgo(1));
    const d = decidePinAttempt(failures);
    expect(d.ok).toBe(false);
    if (!d.ok) {
      expect(d.retryAfterSec).toBeGreaterThan(0);
      expect(d.retryAfterSec).toBeLessThanOrEqual(PIN_LOCKOUT_MS / 1000);
    }
  });

  /*
   * Fumbles on four separate mornings must not add up to a lockout on the
   * fifth. Only what happened inside the window counts.
   */
  it("forgets failures older than the window", () => {
    const old = Array.from({ length: MAX_PIN_ATTEMPTS * 2 }, () =>
      new Date(Date.now() - PIN_LOCKOUT_MS - 60_000),
    );
    expect(decidePinAttempt(old)).toEqual({ ok: true });
  });

  it("counts only the recent ones when old and new are mixed", () => {
    const failures = [
      ...Array.from({ length: 10 }, () => new Date(Date.now() - PIN_LOCKOUT_MS - 1000)),
      ...Array.from({ length: MAX_PIN_ATTEMPTS - 1 }, () => minutesAgo(1)),
    ];
    expect(decidePinAttempt(failures).ok).toBe(true);
  });

  it("unlocks once the oldest counted failure ages out", () => {
    const now = new Date();
    // Five failures, the oldest of them just outside the window.
    const failures = [
      new Date(now.getTime() - PIN_LOCKOUT_MS - 1),
      ...Array.from({ length: MAX_PIN_ATTEMPTS - 1 }, () => new Date(now.getTime() - 1000)),
    ];
    expect(decidePinAttempt(failures, now).ok).toBe(true);
  });
});

describe("what the keypad says when it stops", () => {
  it("rounds up to whole minutes and gets the plural right", () => {
    expect(pinLockoutMessage(30)).toMatch(/1 minute\b/);
    expect(pinLockoutMessage(61)).toMatch(/2 minutes/);
  });

  it("points at the manager, who can fix it by setting a new PIN", () => {
    expect(pinLockoutMessage(120)).toMatch(/manager/i);
  });
});
