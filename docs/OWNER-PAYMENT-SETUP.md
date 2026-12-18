# Taking payments on the website — what we need from you

The ordering website is built. People can browse the menu, pick their sauces and
fill a basket. The last piece is taking the money, and that part can only be set
up by you, because it is your business's bank account the money lands in.

This is everything, in order. Nothing here costs money to set up — Stripe has no
setup fee and no monthly fee. **Steps 1 and 2 take about fifteen minutes and
unblock all the work.** The rest can follow later.

### This is for New Brunswick only, to begin with

Only the New Brunswick shop takes its orders on the website at first. Sayreville
and Paterson carry on exactly as they do today, handing customers to their own
ordering page, until the New Brunswick run has been proven on a real weekend.

That means **one Stripe account now — New Brunswick's.** The money from the
website lands in the account belonging to the owner of that shop and nowhere
else. When the other two shops are switched on they belong to a different
business, so they will need their own Stripe account at that point. Nothing you
set up here has to be undone for that to happen.

---

## Step 1 — Create the Stripe account (about 10 minutes)

Stripe is the company that processes the card payments. It is what almost every
online shop uses, and it is who the money goes through before it reaches your
bank.

**You create this account, not your developer.** It holds your money and your
business details, so it has to be in your name. You will add the developer to it
in the next step.

1. Go to **stripe.com** and click **Sign up**.
2. Use an email address you will keep and can always get into. A business
   address is better than a personal one.
3. Set a strong password and turn on two-factor authentication when it offers —
   this account can move money, so treat it like online banking.
4. When it asks you to "activate payments" or fill in business details, **you can
   skip that for now**. Everything can be built and tested without it. We come
   back to it in step 4, just before the first real customer pays.

**Do not send the password to anybody**, including your developer. They do not
need it.

---

## Step 2 — Add your developer to the account (2 minutes)

This lets them do the technical setup without ever having your password.

1. In Stripe, click the **settings cog** (top right) → **Team and security** →
   **Team**.
2. Click **New member** and enter your developer's email address.
3. Give them the **Developer** role.
4. Send the invite.

That role lets them set up the technical side — the keys the website uses, and
the refund connection in step 5. It does **not** let them move your money or
change your bank details.

You remain the administrator. That is the only role that can change the bank
account or close the business, and it stays with you alone.

---

## Step 3 — The website address

**Already done** — the site is live at **shahzadshalalfoods.com**. Nothing needed
here. It is listed only so the order of steps still makes sense.

One leftover: for **Apple Pay**, Stripe produces a small verification file that
has to go on the website. It is harmless and meant to be public — just forward it
when the developer asks.

---

## Step 4 — Activate real payments in Stripe (about 20 minutes)

Only needed before the first real customer pays. Until then everything runs in
Stripe's "test mode" with pretend cards.

In Stripe, click **Activate payments** and have ready:

- **The business's legal name and address** — exactly as it appears on your tax
  paperwork, not the trading name if they differ. Stripe rejects a name that does
  not match, and a rejection means doing it again.
- **EIN** (the business's federal tax number). If the restaurant trades as a sole
  proprietorship you may use a Social Security Number instead — your accountant
  will know which applies.
- **Business type** — LLC, corporation, sole proprietorship.
- **Industry** — "Restaurants and food" or similar from their list.
- **Your own details as the owner**: legal name, date of birth, home address, and
  the last four of your SSN. Stripe is legally required to verify who owns the
  business; this is normal and applies to every payment processor.
- **Business bank account** — routing number and account number. This is where
  your money arrives, usually a couple of days after each payment.
- **A statement descriptor** — the short name that appears on your customers'
  card statements. Something like `SHAHZADS HALAL`, so nobody rings their bank
  about a charge they do not recognise. A vague descriptor is one of the main
  causes of customers disputing charges they actually made.

Stripe may ask for a photo of your ID or a document proving the business address.
That is routine.

**What it costs to run:** 2.9% plus 30¢ on each card payment. No monthly fee, no
setup fee. On a $20 order that is about 88¢.

---

## Step 5 — The refund connection (your developer does this)

**Nothing for you to do here.** It is written down so that if you see
"Webhooks" in your Stripe settings, you know what it is and do not switch it off.

Refunds now happen **from our own website**, not from inside Stripe. Staff press a
button when something is out of stock; the manager presses the same button for
anything a customer has asked for. Stripe does the actual money movement in the
background.

The webhook is the return path. It is Stripe telling our website "that refund
went through", so the sales figures update themselves. Without it, a refund would
leave the money gone but our numbers still counting it as a sale.

It also covers you if you ever refund **directly inside Stripe** out of habit —
the website finds out anyway and corrects its own figures, instead of quietly
disagreeing with your bank statement.

Your developer sets this up with their own login. If you ever see a setting
called the webhook **signing secret**, treat it like a password and do not share
it in a message.

---

## How refunds work, and what they cost you

Worth reading properly, because two of these surprise people.

**Who can refund what**

| | What they can do |
|---|---|
| **Staff** (the shop screen) | Cancel an order when something is out of stock. The money goes back automatically, in full. |
| **Staff** | **Refund the whole order on the spot**, from the same screen. |
| **Staff** | Flag a refund for the manager instead, when they would rather not decide. |
| **Manager / you** | Refund any order, in full or in part, from the back office. |

**This changed during the build.** It began as "staff raise it, only a manager
pays", which is the safer shape on paper — but it meant a customer handed the
wrong food at two in the morning was told to come back when the manager was
awake. You asked for the shop to be able to settle its own mistake, so it can.

What keeps that safe is not a permission, it is the record. A shop login can
only touch orders belonging to its own shop, and **it cannot move a penny
without typing a name onto the order first**. There is one shared login per
shop, so that typed name is the only way to tell who did it — which is why the
field is compulsory and why it is worth telling the staff that it is kept.

Every one of those refunds appears on your refunds screen afterwards. Nothing a
shop does is hidden from you; it is simply not held up waiting for you.

**An order that is never paid for cancels itself.** A customer who reaches the
card page and wanders off has five minutes before the order is released. They
see the clock counting down, nothing is charged, and the ticket never reaches
the kitchen. This exists so the shop is not looking at a screen of orders that
may or may not be real.

**Stripe keeps its fee on a refund.** This is the one that catches people out.
If you refund a $40 order, the customer gets the whole $40 back, but Stripe does
**not** return the $1.46 it charged you to process it. A refunded order is not
cost-neutral — it costs you the original fee. Checked against Stripe's own
documentation, and it applies to every refund, full or partial.

**The customer does not get their money instantly.** It takes about **5 to 10
business days** to appear back on their card. That is the card networks, not
Stripe, and nobody can speed it up. **Staff need to say this out loud**, because
a customer refunded at 2am who expects the money that night will ring the shop
the next day.

**Refunds come out of your Stripe balance.** If there is not enough in there —
quiet week, or a big refund — Stripe takes it from your bank account instead. Not
a problem, just not a surprise.

**Refund rather than let it become a dispute.** If a customer threatens to call
their bank, refunding is almost always cheaper. A dispute costs you a fee on top
of the money, takes weeks, and you can lose it even when you are right.

**Some orders will have no Stripe payment at all.** Once the rewards programme is
on, a customer with enough points can cover an entire small order, so the total
comes to $0. Those are real orders, the kitchen sees them normally, and the
website marks them paid — but no card was charged, so nothing appears in Stripe.
If an order in your dashboard has no matching Stripe payment, that is why. Money
is not missing.

---

## Step 6 — Two questions for your accountant

These change what customers are charged, so we would rather ask than guess.

1. **Sales tax.** We are charging **6.625%** on everything except bottled water,
   which we are treating as exempt. Is that right for prepared food sold for
   pickup? Specifically: are the sodas and the Snapple taxed? *(The Urban
   Enterprise Zone question is settled — the reduced rate does not apply to
   prepared food, so the full rate is correct.)*
2. **The rewards discount and tax.** We take the reward off **before** calculating
   tax, so a $20 order with $10 off is taxed on $10. That is the normal treatment
   for a discount the shop itself gives, but it is his call to confirm.

Tips are not collected and there is no tip box on the site. If you want one
later, say so then — tips taken through a website have payroll consequences worth
discussing before, not after.

---

## What your developer needs from you

Once steps 1 and 2 are done, they collect everything else from the Stripe
dashboard using their own login. **You do not need to send them anything.**

If for any reason you do send something, send the **publishable** key — it is
designed to be public. Never send the **secret** key or the **webhook signing
secret** by message or email.

---

## What happens after that

How an order will work once this is live:

1. A customer picks their food and pays on the website. Money is taken then —
   there is no paying at the counter.
2. The order appears on the shop's screen with a loud alert.
3. Somebody presses **Accept**. The customer is told their food will be ready
   about **20 minutes from that moment** — the clock starts when the kitchen sees
   it, not when the card goes through.
4. Staff press **Ready**, then **Picked up**. The customer sees each step on the
   website, and gets an email when it is ready.
5. If something is sold out, staff cancel the order, type their name, and it
   refunds automatically. The customer is asked to order again.
6. If a customer wants money back for any other reason, it appears as a flag on
   your dashboard for you to decide on.
7. Online ordering stops at **2:40 AM** so the kitchen can finish by three.

A manager can still switch a sold-out dish off the website in one tap, and nobody
can order it until it is switched back on.

---

## Summary of what's needed

| # | What | Who | How long | Blocking? |
|---|------|-----|----------|-----------|
| 1 | Create Stripe account | Owner | 10 min | **Yes — blocks all payment work** |
| 2 | Invite developer as Developer | Owner | 2 min | **Yes** |
| 3 | Website address | — | — | **Done** |
| 4 | Activate payments (legal name, EIN, bank, ID) | Owner | 20 min | Blocks the first real payment only |
| 5 | Refund connection | Developer | — | Nothing needed from you |
| 6 | Tax questions | Accountant | — | Blocks going live |
| 7 | Apple Pay verification file | Owner → developer | 5 min | Blocks Apple Pay only |

Questions about any of this: ask before guessing. Getting a tax rate or a bank
detail wrong is much more annoying to fix after money has moved.
