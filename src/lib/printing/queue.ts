import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { sha256 } from "@/lib/auth/crypto";
import { STORE_TIME_ZONE } from "@/lib/hours";
import type { StoreSlug } from "@/lib/stores";
import { faultMessage, ticketXml, type Ticket, type TicketLine } from "./epos";

/**
 * Tickets waiting for a printer to come and collect them.
 *
 * Nothing here ever contacts a printer. Server Direct Print runs the other
 * way round — the printer polls us — so every function in this file is
 * either "write a ticket down" or "answer the printer that just asked".
 *
 * See prisma/schema.prisma's PrintJob for why delivery is at-least-once.
 */

/**
 * How long a printer may hold a ticket before we assume it is not coming
 * back.
 *
 * Longer than any real print (a ticket takes about a second, and the
 * printer's own timeout is ten) and shorter than a kitchen's patience. The
 * case it exists for is the plug being pulled between us handing a ticket
 * over and the printer confirming it: without a reclaim, that order's
 * ticket would sit claimed forever and every ticket behind it would queue
 * up behind a printer that no longer exists.
 */
export const RECLAIM_MS = 90_000;

/**
 * Tries before a ticket is parked.
 *
 * Generous, because the overwhelmingly common failure is out of paper, and
 * the right response to out of paper is to keep trying until somebody
 * loads paper. Not unlimited, because a ticket the printer rejects as
 * malformed would otherwise be retried until the shop closed, blocking
 * every ticket behind it.
 */
export const MAX_ATTEMPTS = 12;

/** Don't write "the printer is alive" to the database on every single poll. */
const SEEN_WRITE_EVERY_MS = 60_000;

function shopTime(at: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: STORE_TIME_ZONE,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
}

/**
 * Write down the ticket for an order.
 *
 * Called when the kitchen accepts, from inside the same guarded transition
 * — so the exactly-once-ness is already settled by the status guard and
 * nothing here needs to ask whether it has run before.
 *
 * **It cannot fail the thing that called it.** Accepting an order is a tap
 * on a tablet that must work whether or not there is a printer, whether or
 * not it has paper, and whether or not this table is reachable. A ticket
 * that cannot be queued is a ticket the kitchen reads off the screen, the
 * way they did before any of this existed.
 */
export async function enqueueTicket(orderId: string, reprint = false): Promise<void> {
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        storeSlug: true,
        createdAt: true,
        customerNameSnapshot: true,
        customerPhoneSnapshot: true,
        customerNote: true,
        items: {
          select: { nameSnapshot: true, quantity: true, selectedOptions: true, note: true },
        },
      },
    });
    if (!order) return;

    const lines: TicketLine[] = order.items.map((i) => ({
      quantity: i.quantity,
      name: i.nameSnapshot,
      // Loose JSON, narrowed here rather than trusted — same as the kitchen
      // screen does with the same column.
      options: Array.isArray(i.selectedOptions)
        ? (i.selectedOptions as { optionName?: string }[])
            .map((s) => s?.optionName)
            .filter((s): s is string => typeof s === "string" && s.length > 0)
        : [],
      note: i.note,
    }));

    const ticket: Ticket = {
      orderNumber: order.orderNumber,
      placedAt: shopTime(order.createdAt),
      customerName: order.customerNameSnapshot,
      customerPhone: order.customerPhoneSnapshot,
      lines,
      note: order.customerNote,
      reprint,
    };

    await prisma.printJob.create({
      data: { storeSlug: order.storeSlug, orderId: order.id, body: ticketXml(ticket) },
    });
  } catch {
    // Deliberately swallowed. See the note above: the tap must land.
  }
}

/**
 * Does this key belong to this shop's printer?
 *
 * The shop is in the URL and the key is in the posted body, so knowing one
 * is not enough. Compared as hashes, and a shop with no key set is refused
 * exactly as a wrong key is.
 */
export async function printerBelongsTo(storeSlug: string, key: string): Promise<boolean> {
  if (!key) return false;
  const settings = await prisma.storeSettings.findUnique({
    where: { storeSlug },
    select: { printerKeyHash: true },
  });
  if (!settings?.printerKeyHash) return false;
  return settings.printerKeyHash === sha256(key);
}

/**
 * Note that a printer spoke to us, without writing on every poll.
 *
 * A poll every five seconds for sixteen hours is eleven thousand writes a
 * day per shop to store a fact that is only ever read by a human glancing
 * at a dashboard. Once a minute answers the only question anyone asks of
 * it — "is the printer alive?" — at a sixtieth of the cost.
 */
export async function touchPrinterSeen(storeSlug: string): Promise<void> {
  const now = new Date();
  await prisma.storeSettings.updateMany({
    where: {
      storeSlug,
      OR: [
        { printerSeenAt: null },
        { printerSeenAt: { lt: new Date(now.getTime() - SEEN_WRITE_EVERY_MS) } },
      ],
    },
    data: { printerSeenAt: now },
  });
}

/**
 * Give a shop's printer a new key, and hand the plain one back once.
 *
 * Hex rather than base64url, and twelve bytes rather than thirty-two,
 * because a human types this into a printer's settings page on a tablet
 * keyboard. 96 bits of randomness is far past anything that can be
 * guessed against a server, and `0-9a-f` has no characters that a
 * firmware's input field might quietly reject or a reader might confuse.
 *
 * Returned in the clear exactly once, to the manager who asked for it.
 * After this call nothing in the system can read it back — which is the
 * point, and also why generating a new one is the way to revoke an old.
 */
export async function issuePrinterKey(storeSlug: StoreSlug): Promise<string> {
  const key = randomBytes(12).toString("hex");
  await prisma.storeSettings.update({
    where: { storeSlug },
    data: {
      printerKeyHash: sha256(key),
      printerKeySetAt: new Date(),
      // The old printer is now locked out, so whatever it last said about
      // itself is no longer a fact about the printer that will be polling.
      printerSeenAt: null,
      printerFault: null,
    },
  });
  return key;
}

/**
 * A printer posted here with the wrong key.
 *
 * The caller is still answered with silence — that part was right, and
 * changing it would hand somebody guessing keys a way to tell a
 * configured shop from an unconfigured one. What was wrong was that the
 * MANAGER could not tell either, so a mistyped ID and an unplugged
 * printer produced the same screen and sent somebody looking at the
 * wrong thing.
 *
 * Only recorded for a shop that has a key set, or every stray internet
 * scan would raise an alarm about a printer that does not exist. Written
 * at most once a minute, because this is an unauthenticated path and must
 * not become a way to make us write to the database in a loop.
 */
export async function notePrinterRejected(storeSlug: string): Promise<void> {
  const now = new Date();
  await prisma.storeSettings.updateMany({
    where: {
      storeSlug,
      printerKeyHash: { not: null },
      OR: [
        { printerRejectedAt: null },
        { printerRejectedAt: { lt: new Date(now.getTime() - SEEN_WRITE_EVERY_MS) } },
      ],
    },
    data: { printerRejectedAt: now },
  });
}

/**
 * A ticket that belongs to no order, to prove the paper comes out.
 *
 * Wanted the first evening, when the only way to find out whether any of
 * this worked was to place a real order and pay for it.
 */
export async function enqueueTestTicket(storeSlug: StoreSlug): Promise<void> {
  const body = ticketXml({
    orderNumber: "TEST",
    placedAt: shopTime(new Date()),
    customerName: "Test ticket",
    customerPhone: "Nobody is waiting for this",
    lines: [{ quantity: 1, name: "If you are holding this, printing works", options: [], note: null }],
    note: null,
  });
  await prisma.printJob.create({ data: { storeSlug, orderId: null, body } });
}

export type ClaimedJob = { id: string; body: string };

export type PollResult =
  /** The key did not match. The caller is told nothing; the manager is. */
  | { authorised: false }
  | { authorised: true; job: ClaimedJob | null };

/**
 * A whole printer poll, in ONE database operation.
 *
 * This is the hot path of the entire system and it is worth the SQL. A
 * printer asks this question every few seconds for as long as the shop
 * has power, forever. Done with the Prisma client it was four separate
 * round trips — check the key, stamp "alive", is anything in flight,
 * what is next — four operations to answer "no", several hundred
 * thousand times a month.
 *
 * That is not a theoretical cost. It exhausted the database's monthly
 * allowance in about a day and suspended it, and the shop's website,
 * kitchen screen and checkout all went down together on a trading
 * night. One statement instead of four is the difference between this
 * feature costing a rounding error and costing the business its site.
 *
 * Everything the four queries did is still done, in the same order, with
 * the same guarantees:
 *
 *   * `shop`      — the key must match this shop. No match, no rows, and
 *                   nothing below it touches anything.
 *   * `seen`      — stamps "a printer spoke to us", at most once a
 *                   minute, so a dashboard can tell live from unplugged.
 *   * `candidate` — the oldest ticket that is neither printed nor given
 *                   up on, and only when nothing is already in flight:
 *                   the result POST carries no job id, so two tickets
 *                   out at once would make "it failed" unanswerable.
 *   * `claimed`   — takes it, re-asserting the same conditions in the
 *                   UPDATE. Postgres locks the row for the duration, so
 *                   a second poll arriving at the same instant matches
 *                   nothing rather than handing out the ticket twice.
 *
 * The final SELECT reports whether the key was good separately from
 * whether there was work, because "wrong key" and "nothing to print"
 * have to stay distinguishable to us even though the printer is told
 * the same thing either way.
 */
export async function pollForWork(storeSlug: string, key: string): Promise<PollResult> {
  if (!key) return { authorised: false };

  const rows = await prisma.$queryRaw<
    { authorised: boolean; job_id: string | null; body: string | null }[]
  >`
    WITH shop AS (
      SELECT "storeSlug"
      FROM "StoreSettings"
      WHERE "storeSlug" = ${storeSlug}
        AND "printerKeyHash" = ${sha256(key)}
    ),
    seen AS (
      UPDATE "StoreSettings" s
      SET "printerSeenAt" = now()
      WHERE s."storeSlug" IN (SELECT "storeSlug" FROM shop)
        AND (
          s."printerSeenAt" IS NULL
          OR s."printerSeenAt" < now() - make_interval(secs => ${SEEN_WRITE_EVERY_MS / 1000}::float8)
        )
      RETURNING 1
    ),
    candidate AS (
      SELECT j.id
      FROM "PrintJob" j
      WHERE j."storeSlug" IN (SELECT "storeSlug" FROM shop)
        AND j."printedAt" IS NULL
        AND j."failedAt" IS NULL
        AND (
          j."claimedAt" IS NULL
          OR j."claimedAt" < now() - make_interval(secs => ${RECLAIM_MS / 1000}::float8)
        )
        AND NOT EXISTS (
          SELECT 1
          FROM "PrintJob" f
          WHERE f."storeSlug" = j."storeSlug"
            AND f."printedAt" IS NULL
            AND f."failedAt" IS NULL
            AND f."claimedAt" >= now() - make_interval(secs => ${RECLAIM_MS / 1000}::float8)
        )
      ORDER BY j."createdAt" ASC
      LIMIT 1
    ),
    claimed AS (
      UPDATE "PrintJob" p
      SET "claimedAt" = now(), "attempts" = p."attempts" + 1
      WHERE p.id IN (SELECT id FROM candidate)
        AND p."printedAt" IS NULL
        AND p."failedAt" IS NULL
        AND (
          p."claimedAt" IS NULL
          OR p."claimedAt" < now() - make_interval(secs => ${RECLAIM_MS / 1000}::float8)
        )
      RETURNING p.id, p.body
    )
    SELECT
      EXISTS (SELECT 1 FROM shop) AS authorised,
      (SELECT id FROM claimed) AS job_id,
      (SELECT body FROM claimed) AS body
  `;

  const row = rows[0];
  if (!row?.authorised) return { authorised: false };
  return {
    authorised: true,
    job: row.job_id && row.body ? { id: row.job_id, body: row.body } : null,
  };
}

/**
 * The printer reporting back on whatever we last gave it.
 *
 * No job id comes with this, so "whatever we last gave it" is the most
 * recently claimed unfinished ticket for that shop. Safe because only one
 * is ever in flight.
 *
 * A failure does not consume the ticket: the claim is released and the next
 * poll picks it up again, until the attempt count runs out. That is what
 * makes "load more paper and the tickets come out" true without anybody
 * pressing anything.
 */
export async function recordPrintResult(
  storeSlug: string,
  ok: boolean,
  code: string,
): Promise<void> {
  const job = await prisma.printJob.findFirst({
    where: { storeSlug, printedAt: null, failedAt: null, claimedAt: { not: null } },
    orderBy: { claimedAt: "desc" },
    select: { id: true, attempts: true },
  });

  if (ok) {
    if (job) {
      await prisma.printJob.updateMany({
        where: { id: job.id, printedAt: null },
        data: { printedAt: new Date(), lastError: null },
      });
    }
    // Clear the fault whether or not a job was outstanding: a successful
    // print is proof the paper is back in, and a stale "out of paper"
    // warning on the manager's screen is worse than none.
    await prisma.storeSettings.updateMany({
      where: { storeSlug, printerFault: { not: null } },
      data: { printerFault: null },
    });
    return;
  }

  const message = faultMessage(code);

  if (job) {
    const exhausted = job.attempts >= MAX_ATTEMPTS;
    await prisma.printJob.updateMany({
      where: { id: job.id, printedAt: null, failedAt: null },
      data: exhausted
        ? { failedAt: new Date(), lastError: message }
        : { claimedAt: null, lastError: message },
    });
  }

  await prisma.storeSettings.updateMany({
    where: { storeSlug },
    data: { printerFault: message },
  });
}

/**
 * What the manager's screen says about each shop's printer.
 *
 * Deliberately not "ok / not ok". A printer nobody has set up, a printer
 * that has not been heard from since lunchtime, and a printer that is out
 * of paper need three different sentences and three different people to
 * do something about them.
 */
/**
 * "4 minutes ago", for the one line a manager actually reads.
 *
 * Coarse on purpose: a printer last heard from 50 seconds ago and one
 * heard from 70 seconds ago are the same printer, and a ticking clock on
 * a page that is glanced at twice a day is a distraction, not information.
 */
export function agoLabel(at: Date, now: number): string {
  const seconds = Math.max(0, Math.round((now - at.getTime()) / 1000));
  if (seconds < 90) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * Generous on purpose: three times the slowest sane polling interval.
 *
 * The question is "is it plugged in and on the wifi", not "did it poll in
 * the last second". A shop's wifi dropping one request must not light up
 * a warning.
 */
const ONLINE_WITHIN_MS = 90_000;

/**
 * Every shop's printer, ready to render.
 *
 * The clock is read here rather than in the page, because reading one
 * during a component's render is exactly the impurity the React Compiler
 * refuses — and it is right to: the same render would produce a different
 * answer each time it ran.
 */
export async function printerBoard(
  shops: readonly { slug: StoreSlug; name: string }[],
): Promise<
  {
    slug: string;
    name: string;
    configured: boolean;
    lastSeenLabel: string | null;
    online: boolean;
    wrongKeyLabel: string | null;
    fault: string | null;
    waiting: number;
    failed: number;
  }[]
> {
  const now = Date.now();
  return Promise.all(
    shops.map(async (shop) => {
      const status = await printerStatus(shop.slug);
      return {
        slug: shop.slug,
        name: shop.name,
        configured: status.configured,
        lastSeenLabel: status.lastSeenAt ? agoLabel(status.lastSeenAt, now) : null,
        online: status.lastSeenAt ? now - status.lastSeenAt.getTime() < ONLINE_WITHIN_MS : false,
        // Only worth saying while it is still happening. A rejection from
        // last Tuesday is history, not a fault.
        wrongKeyLabel:
          status.rejectedAt && now - status.rejectedAt.getTime() < ONLINE_WITHIN_MS
            ? agoLabel(status.rejectedAt, now)
            : null,
        fault: status.fault,
        waiting: status.waiting,
        failed: status.failed,
      };
    }),
  );
}

export async function printerStatus(storeSlug: StoreSlug) {
  const [settings, waiting, failed] = await Promise.all([
    prisma.storeSettings.findUnique({
      where: { storeSlug },
      select: {
        printerKeyHash: true,
        printerKeySetAt: true,
        printerSeenAt: true,
        printerRejectedAt: true,
        printerFault: true,
      },
    }),
    prisma.printJob.count({ where: { storeSlug, printedAt: null, failedAt: null } }),
    prisma.printJob.count({ where: { storeSlug, failedAt: { not: null } } }),
  ]);

  return {
    configured: Boolean(settings?.printerKeyHash),
    keySetAt: settings?.printerKeySetAt ?? null,
    lastSeenAt: settings?.printerSeenAt ?? null,
    rejectedAt: settings?.printerRejectedAt ?? null,
    fault: settings?.printerFault ?? null,
    waiting,
    failed,
  };
}
