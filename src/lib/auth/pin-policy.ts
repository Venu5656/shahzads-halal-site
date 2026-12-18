/**
 * What counts as a usable kitchen PIN, and how many wrong tries are allowed.
 *
 * Pure, so every branch can be checked without a database — the same reason
 * decideLogin and decideKitchenAccess live apart from theirs.
 *
 * A six-digit PIN is a hundred thousand guesses short of a password, and
 * that is a deliberate trade: the people typing it are standing in the
 * kitchen with their hands full at one in the morning, and a password on a
 * shared tablet gets written on the wall beside it. What makes six digits
 * safe enough is not the digits, it is the rate limit — so the limit below
 * is the real security control on this screen, not the length.
 */

export const PIN_LENGTH = 6;

/** Wrong tries allowed per shop before the keypad stops answering. */
export const MAX_PIN_ATTEMPTS = 5;

/** How long the shop is locked out after that, and the window tries age out of. */
export const PIN_LOCKOUT_MS = 10 * 60 * 1000;

/**
 * The PINs that are not PINs.
 *
 * Birthdays and keypad patterns are what people actually choose, and a shop
 * PIN is typed in front of customers all day — somebody WILL watch it being
 * entered. Refusing the obvious ones is worth the three seconds of
 * annoyance it costs once.
 */
const OBVIOUS = new Set([
  "000000",
  "111111",
  "222222",
  "333333",
  "444444",
  "555555",
  "666666",
  "777777",
  "888888",
  "999999",
  "123456",
  "654321",
  "012345",
  "123123",
  "121212",
  "112233",
  "696969",
  "123321",
]);

/** Why this PIN cannot be used, or null when it is fine. */
export function pinProblem(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return "A PIN is six digits, nothing else.";
  if (pin.length !== PIN_LENGTH) return `A PIN is exactly ${PIN_LENGTH} digits.`;
  if (OBVIOUS.has(pin)) return "That one is too easy to guess. Pick another.";

  // 123456 is caught above; this catches 234567 and 876543 as well.
  const digits = [...pin].map(Number);
  const runs = digits.every((d, i) => i === 0 || d === digits[i - 1]! + 1);
  const falls = digits.every((d, i) => i === 0 || d === digits[i - 1]! - 1);
  if (runs || falls) return "That one is too easy to guess. Pick another.";

  return null;
}

export type PinDecision = { ok: true } | { ok: false; retryAfterSec: number };

/**
 * May this shop try a PIN? `failures` are the times of recent wrong tries.
 *
 * Counted per SHOP rather than per device, because the thing being guessed
 * belongs to the shop: letting each new browser have its own five tries
 * would turn the limit into no limit at all.
 */
export function decidePinAttempt(failures: Date[], now: Date = new Date()): PinDecision {
  const t = now.getTime();
  const recent = failures
    .map((d) => d.getTime())
    .filter((time) => t - time < PIN_LOCKOUT_MS)
    .sort((a, b) => b - a);

  if (recent.length < MAX_PIN_ATTEMPTS) return { ok: true };

  const oldest = recent[MAX_PIN_ATTEMPTS - 1]!;
  return { ok: false, retryAfterSec: Math.ceil((PIN_LOCKOUT_MS - (t - oldest)) / 1000) };
}

/** What the keypad says when it has stopped answering. */
export function pinLockoutMessage(retryAfterSec: number): string {
  const mins = Math.ceil(retryAfterSec / 60);
  return `Too many wrong tries. Try again in ${mins} minute${mins === 1 ? "" : "s"}, or ask the manager.`;
}
