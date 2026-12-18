# Texting your customers — what we need from you

The sign-up form on the website is already live and already collecting phone
numbers. Go to the homepage, scroll to **Join the list**, and you will see it:
an email box, a mobile number box, and a tick-box for texts.

What it cannot do yet is send a text. Not because the website isn't finished —
because in the United States you are not allowed to send marketing texts from
an unregistered number. The phone networks block them. Registering is a form,
a small fee, and a wait of one to three weeks, and **only you can fill it in**,
because it asks for your business's tax details.

This is everything, in order.

> **Start this now, even though the list is small.** Today there are **no
> subscribers at all** — the form has been live but nobody has joined yet. That
> sounds like a reason to wait. It is the opposite. Approval takes one to three
> weeks and never expires, the running cost is about **$3 a month** whether you
> text ten people or four hundred, and every number collected between now and
> approval is saved and waiting. If you register now, the day it is approved we
> text everyone who signed up. If you wait until the list is worth texting,
> you then sit out three more weeks.

---

## First, one question only you can answer

**Does the business have an EIN — a federal tax ID number?**

An EIN looks like `12-3456789`. You have one if the business is an LLC or a
corporation, or if you have ever had employees on payroll. It is on your tax
returns and on the letter the IRS sent when you got it (form CP-575).

- **Yes, there's an EIN.** Good — that is the normal route, and the rest of
  this document is written for it.
- **No EIN, it's just me and my social security number.** There is a separate,
  cheaper route called *Sole Proprietor* registration. It works, but it is
  capped at one phone number and much slower sending. Tell your developer and
  they will adjust.

Everything below assumes **yes**.

---

## Step 1 — Create the Twilio account (about 10 minutes)

Twilio is the company that actually sends the texts. It is the standard choice
and it is what the website is already written to use.

**You create this account, not your developer.** It is billed to your card and
registered to your business, so it has to be in your name.

1. Go to **twilio.com** and click **Sign up**.
2. Use a business email address you will keep and can always get into. Twilio
   sends the registration approval to it, and the phone networks will later
   use it to verify you are a real person.
3. Turn on two-factor authentication when it offers.
4. When it asks what you are building, say **SMS** and **marketing/alerts**.
5. Add a card. Twilio is pay-as-you-go — there is no plan or contract.

**Do not send the password to anybody**, including your developer.

---

## Step 2 — Add your developer to the account (2 minutes)

In Twilio, go to **Admin** (top right) → **Account** → **Manage users** →
**Invite user**, and enter your developer's email.

That lets them do the technical setup and read the error logs without ever
having your password or your card.

---

## Step 3 — Have these details in front of you

The registration form is unforgiving about this: the phone networks check what
you type against public business records, and a mismatch fails the application
and costs you another week. **Copy the business name and address exactly as
they appear on your tax paperwork** — not as they appear on the sign over the
door.

| What they ask for | Where you find it |
|---|---|
| **Legal business name** | Your IRS letter or tax return. If it is "Shahzad Halal Food LLC" on the paperwork, type that, not "Shahzad's Halal Food" |
| **EIN** (tax ID) | Same place. Nine digits |
| **Business type** | LLC / Corporation / Partnership / Sole Proprietorship |
| **Industry** | Food & Beverage, or Retail |
| **Registered business address** | The one on the tax filing — which may be your home or your accountant's office, not a shop |
| **Website** | `https://shahzadshalalfoods.com` |
| **Your name, job title, email, mobile** | As the authorised representative. "Owner" is a fine title |

You will also be asked for a **brand contact email** and then sent a code to
it. That is a required identity check — it cannot be skipped, and it has to be
an address you can open straight away.

---

## Step 4 — Register, in three parts (about 30 minutes of typing)

All three happen in one place in Twilio: **Messaging** → **Regulatory
Compliance** → **Onboarding**. Work through the tabs in order.

**Part A — Customer Profile.** Your business details from step 3. Twilio
reviews this themselves, usually within 72 hours. You can carry straight on to
part B while it is pending.

**Part B — Brand.** The same details, sent on to the phone networks. When it
asks whether you want **Standard** or **Low-Volume Standard**, choose
**Low-Volume Standard**. It costs $40 less to set up and about $8 a month less
to keep, and its limit is 6,000 texts a day — around a thousand times more
than you will ever send. Approval is usually minutes; occasionally it goes to a
human reviewer and takes seven business days or more.

**Part C — Campaign.** This is the one that describes *what* you will text
people and *how they agreed to it*. It is also the one that most often gets
rejected, and the reason is nearly always a vague answer.

**Your developer will write the wording for part C and send it to you to paste
in.** Do not improvise it. The form asks how people opt in, and the answer has
to match the website word for word — the reviewer opens the page and checks.
It already says the right things; the risk is only that the form describes it
differently.

While you are in part C you will also **buy a phone number**. Ask for a **732
or 848 area code** so it looks local to New Brunswick and Parlin. It costs
$1.15 a month. One number covers all three shops.

Then it is a wait: **up to 5 business days** for the campaign.

---

## Step 5 — Tell your developer

When Twilio shows the campaign as **approved**, tell them. They will switch on
the sending, and the first thing that goes out is a one-off confirmation text
to everyone who ticked the box, asking them to reply **YES**.

That reply is not red tape — it is the thing that protects you. Anyone can type
a stranger's number into a web form. Until the handset itself answers, there is
no proof the number belongs to the person who gave it, and texting a stranger
is how a complaint turns into a fine. The website will not send a single offer
to a number that has not replied.

---

## What it costs

**One-time: about $19.** $4 to register the brand, $15 for the campaign review.

**Every month: about $3.** $1.50 for the campaign, $1.15 for the phone number.
That is the whole standing cost, and it does not change with the size of the
list.

**Per text: about 1.3 cents.** Twilio charges $0.0083 and the phone network
adds roughly half a cent on top.

So, in round numbers:

| Subscribers | 4 texts a month costs |
|---|---|
| 50 | about $6 a month |
| 200 | about $14 a month |
| 400 | about $24 a month |

One warning about that figure: **a text is charged per 160 characters.** A long
message is two charges, and the "Reply STOP to stop" ending counts toward the
160. Keep an offer to one short line and a link and it stays one charge.

---

## What you are agreeing to when you register

The registration says, in your name, that you will do these things. They are
already built into the website, but they bind you too — including at the
counter.

- **Up to 4 texts a month.** That is the number the sign-up form promises
  customers, so it is the number the networks will hold you to.
- **Nobody is texted who did not tick the box and reply YES.** Not a phone
  number off an old order, not a number someone gave over the phone.
- **STOP means stopped, immediately and for good.** It is handled
  automatically. If someone says it to you at the counter instead, tell your
  developer so the list is updated — and do not add them back.
- **No texts late at night.** The rule is no earlier than 8am and no later
  than 9pm. Your kitchen is open until 3am; the texting is not.
- **Offers only, from this business.** Not other people's offers, and nothing
  about loans, gambling or anything regulated.

The fine for getting this wrong is set per text message, not per complaint,
which is why the website is built to refuse rather than to trust.

---

## Questions worth asking before you start

1. **Is there an EIN?** Everything above changes if not. See the top.
2. **Do you want texts at all,** given email is already working and free? Texts
   get read far more often; they also cost money and carry the rules above.
3. **How are you going to get people onto the list?** A card by the register
   with a QR code to the sign-up form is the usual answer, and it costs
   nothing. The registration is worth very little without it.

---

# Appendix — the exact wording for part C

Written by your developer, against what the website actually does. **Paste
these in as they are.** The reviewer opens the sign-up page and compares it to
what the form claims, so changing a word here can cost a week.

Check the first one for accuracy before pasting — it describes your business,
and only you know whether the three locations are listed right.

### Use case

Select **Low Volume Mixed**.

### Campaign description

> Shahzad's Halal Food is a halal restaurant with three locations in New
> Brunswick, Parlin and Paterson, New Jersey. We send occasional promotional
> offers and new menu announcements to customers who signed up on our website
> and confirmed their mobile number by replying YES. Up to 4 messages per
> month. Recipients are our own retail customers only. We do not send on behalf
> of any third party, and we do not share, rent or sell the list.

### How people opt in ("message flow")

> Customers opt in on our website at https://shahzadshalalfoods.com — the "Join
> the list" section of the homepage. They enter their email address, optionally
> enter a mobile number, and tick a checkbox that is unticked by default. The
> checkbox label reads in full: "Text me offers from Shahzad's Halal Food at
> the number above. Recurring automated marketing texts, up to 4 a month.
> Consent is not a condition of any purchase. Message and data rates may apply.
> Reply STOP to stop, HELP for help." Our Terms
> (https://shahzadshalalfoods.com/legal/terms) and Privacy Policy
> (https://shahzadshalalfoods.com/legal/privacy) are linked beside the form.
> Consent to texts is a separate tick from the email sign-up and is never a
> condition of placing an order. After submitting the form the customer must
> open a confirmation link sent to their email address. We then send one
> confirmation text to the mobile number asking them to reply YES, and no
> marketing message is ever sent to a number that has not replied YES from the
> handset itself. There is no keyword opt-in and no opt-in at the point of sale.

### Sample messages

1. > Shahzad's Halal Food: reply YES to confirm you want our offers by text, up to 4/month. Msg & data rates may apply. Reply STOP to stop, HELP for help.
2. > Shahzad's Halal Food: new on the menu this week — beef chapli over rice, on Easton Ave in New Brunswick. See it: shahzadshalalfoods.com/menu Reply STOP to stop.
3. > Shahzad's Halal Food: the Parlin shop is open late tonight until 3am. Full menu and prices: shahzadshalalfoods.com/menu Reply STOP to stop.

### The automatic replies

| Field | Paste this |
|---|---|
| **Opt-out message** | Shahzad's Halal Food: you are unsubscribed and will receive no further texts from us. Reply START to rejoin. |
| **Help message** | Shahzad's Halal Food offers, up to 4 msgs/month. Msg & data rates may apply. Call (848) 202-1430 or see shahzadshalalfoods.com. Reply STOP to unsubscribe. |
| **Opt-in message** | Shahzad's Halal Food: you are subscribed to offers, up to 4 msgs/month. Msg & data rates may apply. Reply STOP to stop, HELP for help. |
| **Opt-out keywords** | STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT |
| **Help keywords** | HELP, INFO |
| **Opt-in keywords** | YES, START, UNSTOP |

### The two yes/no questions

- **Messages contain embedded links** — **Yes.** They link to our own menu page.
- **Messages contain embedded phone numbers** — **No.**
