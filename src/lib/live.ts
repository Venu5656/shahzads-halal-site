/**
 * How often each screen asks whether anything has changed.
 *
 * Different numbers because the cost of being late is different. A ticket
 * nobody has seen is food not being cooked, so the kitchen is quickest. The
 * manager is looking over the night rather than working it. The customer is
 * walking to the shop, not watching a stopwatch — and they are on a phone,
 * on mobile data, so the gap is widest there.
 *
 * These are polls of a few bytes, not page loads; see
 * components/live/useLiveRefresh for why that distinction is the whole
 * design.
 */

/**
 * One number can switch the lot off, which is how the end-to-end suite
 * runs.
 *
 * Playwright drives these exact screens, and a refresh landing in the
 * middle of an assertion detaches the element it was holding — a failure
 * that lands on a different test each run and reads as flakiness. The suite
 * sets this to 0 and polls nothing. Read at build time, so it cannot be
 * flipped by accident in production.
 */
const OVERRIDE = process.env.NEXT_PUBLIC_LIVE_REFRESH_MS;
const override = OVERRIDE === undefined || OVERRIDE === "" ? null : Number(OVERRIDE);
const configured = override !== null && Number.isFinite(override) ? override : null;

/** The tablet on the counter. */
export const KITCHEN_REFRESH_MS = configured ?? 10_000;

/** The manager's copy of the same queue. */
export const MANAGER_REFRESH_MS = configured ?? 15_000;

/** The customer watching their own order. */
export const CUSTOMER_REFRESH_MS = configured ?? 20_000;
