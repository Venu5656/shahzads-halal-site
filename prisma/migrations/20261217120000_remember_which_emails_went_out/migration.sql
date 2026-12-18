-- Two stamps recording that a customer was actually emailed.
--
-- The status columns cannot answer this. A status change can be retried —
-- a double tap on a tablet, a replayed Stripe webhook, a manager clearing a
-- stuck ticket — and every retry would send another copy of "your food is
-- ready" to somebody already standing at the counter.
ALTER TABLE "Order" ADD COLUMN "confirmedNoticeAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "readyNoticeAt" TIMESTAMP(3);
