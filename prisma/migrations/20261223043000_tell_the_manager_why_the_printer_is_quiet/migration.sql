-- Two things learned the first time a printer would not print.
--
-- The first: a wrong key is answered with silence, which is right for
-- anybody guessing keys and useless for the manager. "A printer is reaching
-- us with the wrong ID" and "no printer is reaching us at all" looked
-- identical on screen and need completely different fixes. The refusal
-- stays silent to whoever sent it; it stops being silent to the manager.
ALTER TABLE "StoreSettings" ADD COLUMN "printerRejectedAt" TIMESTAMP(3);

-- The second: proving the paper comes out should not require taking a
-- stranger's money. A test ticket belongs to no order.
ALTER TABLE "PrintJob" ALTER COLUMN "orderId" DROP NOT NULL;
