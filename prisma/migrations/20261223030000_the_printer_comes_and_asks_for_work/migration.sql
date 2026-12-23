-- The printer stops being something we talk to, and becomes something that
-- talks to us.
--
-- The TM-m30III supports Epson's Server Direct Print: it posts "anything for
-- me?" to a URL every few seconds and prints whatever comes back. That is the
-- opposite of how printing usually works, and it is the only shape that fits
-- this system — there is no machine in the shop to run a driver on, no way to
-- reach into the shop's network from a serverless function, and no connection
-- open at the moment somebody presses Accept.
--
-- So the ticket is written down and waits to be collected. Everything below
-- exists to make waiting safe.

-- Each shop's printer proves it is that shop's printer with a key the manager
-- generates and types into the printer's own settings page. Hashed, because
-- the printer sends it on every single poll and it is therefore a bearer
-- token, not a password.
ALTER TABLE "StoreSettings"
  ADD COLUMN "printerKeyHash"  TEXT,
  ADD COLUMN "printerKeySetAt" TIMESTAMP(3),
  ADD COLUMN "printerSeenAt"   TIMESTAMP(3),
  ADD COLUMN "printerFault"    TEXT;

-- A ticket waiting to be collected.
--
-- Delivery is at-least-once on purpose. The printer's result POST carries no
-- job id — it refers to whatever we last handed it — so a reply lost on the
-- way back leaves a printed ticket looking unprinted and it goes out again.
-- Two copies of one order is a mild annoyance; a ticket that silently never
-- appears is food nobody cooks.
CREATE TABLE "PrintJob" (
  "id"        TEXT         NOT NULL,
  "storeSlug" TEXT         NOT NULL,
  "orderId"   TEXT         NOT NULL,
  "body"      TEXT         NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimedAt" TIMESTAMP(3),
  "printedAt" TIMESTAMP(3),
  "failedAt"  TIMESTAMP(3),
  "lastError" TEXT,
  "attempts"  INTEGER      NOT NULL DEFAULT 0,

  CONSTRAINT "PrintJob_pkey" PRIMARY KEY ("id")
);

-- The one query the printer makes, every few seconds, for years: this shop's
-- oldest ticket that is neither printed nor given up on.
CREATE INDEX "PrintJob_storeSlug_printedAt_failedAt_createdAt_idx"
  ON "PrintJob"("storeSlug", "printedAt", "failedAt", "createdAt");
CREATE INDEX "PrintJob_orderId_idx" ON "PrintJob"("orderId");

-- An order that is deleted takes its unprinted paperwork with it.
ALTER TABLE "PrintJob"
  ADD CONSTRAINT "PrintJob_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
