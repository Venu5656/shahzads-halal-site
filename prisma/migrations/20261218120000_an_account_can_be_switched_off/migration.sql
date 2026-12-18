-- Switching a login off.
--
-- Until now the only way to stop a login working was to delete the row, which
-- takes its orders, its audit trail and its price history with it — or to
-- change the password and hope the old one was not written on anything. A
-- shared shop password WILL walk out of the building, and when it does
-- somebody needs a button.
--
-- Null means a working account. A timestamp rather than a boolean because
-- "when did this stop" is the question asked afterwards, and a boolean cannot
-- answer it.
ALTER TABLE "User"
  ADD COLUMN "disabledAt" TIMESTAMP(3);

-- Every account that exists today is a working one.
CREATE INDEX "User_role_disabledAt_idx" ON "User"("role", "disabledAt");
