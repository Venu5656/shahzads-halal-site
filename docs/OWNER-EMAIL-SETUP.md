# Getting the shop's email working

## Status — this is DONE, in production

Nothing here is outstanding. Verified against the live Resend logs on
2026-12-18:

* `shahzadshalalfoods.com` was verified in Resend on 29 November.
* All four DNS records are live: DKIM on `resend._domainkey`, SPF and the
  return-path MX on `send`, and DMARC on `_dmarc`.
* `RECEIPT_FROM_EMAIL` **is set in production** to
  `Shahzad's Halal Food <hello@shahzadshalalfoods.com>`.
* Real mail is being delivered to external recipients — a list
  confirmation reached a `@yahoo.com` address, which the Resend sandbox
  would have refused.

**How this was briefly misread.** The local `.env` has
`RECEIPT_FROM_EMAIL=""`, and that was taken as the production state
without checking. It is not: production is configured separately in
Vercel, where the variable was created as **Secret** type — so
`vercel env pull` returns `[SENSITIVE]` rather than the value, and the
only way to see what the site sends as is to read the Resend logs. The
local file has since been set to match.

### Replies are read

`hello@shahzadshalalfoods.com` is not a black hole. The root domain
carries MX records pointing at `fwd1.porkbun.com` and `fwd2.porkbun.com`
— Porkbun's forwarding — and mail to it lands in **Shahzad's personal
inbox**. So a customer who hits reply on a receipt reaches a person.

Worth knowing because it is invisible from the code: nothing in this
repository says where `hello@` goes, and the next person to ask will be
looking at a `from` address with no mailbox behind it in Resend.

### The one optional thing left

DMARC is `v=DMARC1; p=none;` with no `rua=`, so nobody receives the
aggregate reports that would reveal somebody sending mail as the shop.

This is a fair place to stop. The reports are daily XML, meant for a
machine, and pointing them at the owner's personal inbox produces noise
he will never read and may well mark as spam. If it is ever wanted, send
them to a free aggregator rather than a person. `p=none` with DKIM
aligned — which is the case here — already satisfies what Gmail and Yahoo
ask of senders.

The rest of this document is the record of how the domain was set up, and
the instructions for whoever sets up a sending domain for the second
business when Sayreville and Paterson go live.

---

## Why it matters

Mail is sent through [Resend](https://resend.com).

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

## Step 5 — Add DMARC — DONE, with one thing missing

`_dmarc` is already set to `v=DMARC1; p=none;`. That satisfies Gmail and
Yahoo's requirement, so it is not blocking anything.

It has **no `rua=` address**, which means nobody is receiving the reports.
Those reports are how you find out that somebody is sending mail as the
shop, and how you know it is safe to tighten the policy later. Worth
adding when convenient:

| Type | Name | Value |
|---|---|---|
| `TXT` | `_dmarc` | `v=DMARC1; p=none; rua=mailto:<an address somebody reads>` |

`p=none` means "watch, do not block" — the right place to start. Tighten to
`quarantine` only once the reports show nothing but your own mail.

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
