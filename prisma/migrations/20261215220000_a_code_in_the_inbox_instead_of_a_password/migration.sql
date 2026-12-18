-- Most customers will never set a password.
--
-- They are made at the checkout as guests — a name, a mobile and an email,
-- then straight to paying — so there is nothing to type the next time they
-- come back. A six-digit code emailed to the address on the account is how
-- they get in, and this is the token purpose that carries it.
--
-- Postgres cannot add an enum value and use it in the same transaction, so
-- this migration adds the value and nothing else.
ALTER TYPE "EmailTokenPurpose" ADD VALUE IF NOT EXISTS 'LOGIN_CODE';
