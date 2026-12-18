# Getting the shop's email working

**Status: this is the blocker.** Until it is done, no customer can receive
anything from the site — and because signing in is done with an emailed
code, that means no customer can get back into their account at all.

It is first in the queue because the slow part is DNS, which runs on its
own clock and cannot be hurried. Start it before the Stripe account.

---

## Why it is broken right now

Mail is sent through [Resend](https://resend.com). The site is configured
with a Resend API key but **no verified sending domain**, so it falls back
to `onboarding@resend.dev` — Resend's sandbox address, which only delivers
to the inbox of the Resend account owner. Mail to anybody else is refused.

Seven kinds of mail depend on this:

| | What it is | What happens without it |
|---|---|---|
| `login-code` | The six digits that sign a customer in | **They cannot sign in at all** |
| `order-confirmed` | The receipt, when the kitchen accepts | No receipt |
| `order-ready` | "It is on the counter" | They wait and wonder |
| `verify` | Proving an address | Stuck |
| `reset` | Forgotten password (staff) | Stuck |
| `marketing` | The offers | Nothing goes out |
| `list-confirm` | Joining the offers list | Nothing goes out |

---

## What you need before you start

* Access to the **Resend account** (whoever created it).
* Access to **wherever the DNS for `shahzadshalalfoods.com` is managed**.
  That is usually the registrar — Vercel, GoDaddy, Namecheap, Cloudflare.
  If nobody is sure, it is whoever set the website live.
* Access to the **Vercel project** to set an environment variable.

Fifteen minutes of work. Then up to 72 hours of waiting, usually under one.

---

## Step 1 — Add the domain in Resend

1. Resend dashboard → **Domains** → **Add Domain**.
2. Enter **`shahzadshalalfoods.com`**.
3. Choose the region closest to the customers — **US East** for New Jersey.
4. Leave the Return-Path default (`send.shahzadshalalfoods.com`).

> **Root domain or subdomain?** Resend suggests a subdomain as best
> practice. Use the root here: a receipt from `orders@shahzadshalalfoods.com`
> reads as the shop, and `orders@notifications.shahzadshalalfoods.com` reads
> as software. The caveat is below, under *When the offers get big*.

## Step 2 — Copy the records into DNS

Resend's **Records** tab now shows three records. **Copy and paste them —
do not retype.** A DKIM key is a few hundred characters and one wrong one
fails silently.

They will look roughly like this, but **use the values Resend shows you**:

| Type | Name | Value |
|---|---|---|
| `MX` | `send` | `feedback-smtp.us-east-1.amazonses.com` (priority 10) |
| `TXT` | `send` | `v=spf1 include:amazonses.com ~all` |
| `TXT` | `resend._domainkey` | `p=MIGfMA0GCSqGSIb3DQ…` (the long one) |

Two traps:

* **If the DNS is on Cloudflare**, set these records to **DNS only** — grey
  cloud, not orange. Proxying stops verification completing.
* Some registrars append the domain automatically. If entering `send` turns
  into `send.shahzadshalalfoods.com.shahzadshalalfoods.com`, enter the full
  name instead, or just `@`-relative — check what the host shows afterwards.

## Step 3 — Verify

Resend checks on its own, usually within 15 minutes. If it is still
pending, check the records are publicly visible with Resend's own tool at
<https://dns.email/>. After 72 hours, use **Restart verification** in the
dashboard.

The domain must read **Verified** before the next step is worth doing.

## Step 4 — Tell the site which address to send from

In **Vercel → the project → Settings → Environment Variables**, set:

```
RECEIPT_FROM_EMAIL="Shahzad's Halal Food <orders@shahzadshalalfoods.com>"
```

Set it for **Production** (and Preview, if previews should send).

The mailbox does not need to exist — nothing is received at it. But see
*Where replies go* below, because a customer will hit reply.

Then **redeploy**. Environment variables are read at boot; an existing
deployment will not pick it up.

## Step 5 — Add DMARC

Once verified, add one more TXT record. Gmail and Yahoo now require it from
bulk senders, and without it good mail lands in spam.

| Type | Name | Value |
|---|---|---|
| `TXT` | `_dmarc` | `v=DMARC1; p=none; rua=mailto:<an address you read>` |

`p=none` means "watch, do not block" — the right place to start. Tighten it
to `quarantine` later, once the reports show only your own mail.

## Step 6 — Prove it works

Not with a `@example.test` address, and not with the Resend account's own
inbox — both would pass for the wrong reasons. Use a **real address on a
different provider** (a Gmail account nobody at the shop owns):

1. Go to the live site, `/login`.
2. Enter that address, ask for a code.
3. It should arrive within a minute, **in the inbox, not spam**.
4. Open Resend → **Logs** and confirm it shows `delivered`, not `bounced`.

If it lands in spam, DMARC (step 5) is usually the missing piece.

---

## Things worth knowing afterwards

### Where replies go

`orders@shahzadshalalfoods.com` sends but receives nothing. A customer who
replies to a receipt is writing into a void. Either make it a real mailbox
or an alias forwarding to whoever reads the shop's mail — this is a
five-minute job and it will otherwise lose somebody's complaint.

### When the offers get big

Transactional mail (login codes, receipts) and marketing mail (offers) go
out from the same domain today. That is fine at this size. If an offer
campaign ever collects spam complaints, it damages the reputation of the
domain the **login codes** go out on, and customers start being unable to
sign in. If the list grows past a few hundred, move the offers to their own
subdomain so one cannot poison the other.

### The free tier

Resend's free tier is a few thousand emails a month. Every order sends two
(accepted, ready), plus a code each time somebody signs in. Three shops at
thirty orders a day will pass it. Watch the usage page before it bites.

### Local development sends nothing

`.env.local` sets `EMAIL_TRANSPORT=outbox`, which writes mail to
`.mail/outbox.jsonl` instead of sending it. That is deliberate — it keeps
test runs from mailing real people. **It must never be set in production**,
where it would silently write every receipt to a file.
