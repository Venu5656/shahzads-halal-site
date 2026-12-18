# Loyalty and refunds — the settled rules

Agreed with the owner, December 2026. Every path below has a defined answer,
including the ones that only appear when two rules meet. Nothing here is a
placeholder and nothing is inferred — where a rule looks arbitrary it was asked
about explicitly and this is the answer that came back.

**This file is the source of truth for the rule engine.** If code and this file
disagree, the code is wrong.

---

## Earning

| | |
|---|---|
| Rate | **1 point per $1** |
| Measured on | the **pre-tax, post-discount** subtotal |
| Applies to | **pickup orders only** — delivery goes to DoorDash and earns nothing |
| Vests | at payment, not at pickup |

A $30 order with a $10 reward applied earns **20 points**, not 30. You earn on
what you actually spent.

Tax never earns. A $10 order that totals $12 after tax earns 10 points.

---

## Redeeming

| | |
|---|---|
| Threshold | **100 points or more** |
| Reward value | **balance × $0.10** — 100 pts = $10, 150 pts = $15, 230 pts = $23 |
| Cap | the reward can never exceed the order subtotal |
| Remainder | **carries** — only the points actually used are spent |
| When | **not on the order that crossed the threshold.** The next order, same day is fine |
| Minimum order | **$12**, measured on the subtotal **before** the discount |
| Cart must contain | at least one item that is not a beverage and not a dessert. **Sides count as food** — a $10 gyro plus fries qualifies, and three sides on their own qualify. Soda and dessert alone do not |
| Applied | **before tax** |

They can sit on a balance as long as they like. There is no expiry.

### The cap, worked

200 points is a $20 reward. Spent on a $15 platter:

- discount is capped at **$15**, not $20
- points spent: **150**
- **50 points carry** (= $5)
- the order earns **0** points, because $15 − $15 = $0

### A $0 order is allowed

The cap means the discount can clear the whole bill. Discount comes off before
tax, so a $0 subtotal means $0 tax and **$0 total**.

Stripe cannot process a charge under 50¢, so these orders **skip Stripe
entirely and are marked paid**. They are real orders and the kitchen sees them
exactly like any other.

### What the customer is shown

A carried balance below 100 is not spendable yet. The checkout must say

> 50 points · 50 more until your next $10 reward

and **never** "$5 reward available", which reads as broken when the button will
not take it.

---

## Refunds and the ledger

A refund returns the customer to **exactly the balance they held before the
order**. That takes two entries, not one, and missing the second is the bug this
section exists to prevent.

| On refund | |
|---|---|
| Points **earned** on the refunded amount | **removed** — they did not spend that money |
| Points **spent** on that order | **restored** — they did not receive the food |
| Floor | the balance never goes negative. 0 is 0 |

### The simple case

Balance 60 → $20 order earns 20 → **80** → refunded → back to **60**.

### The case that needs both entries

Four platters, one out of stock. This is the one that goes wrong if only the
clawback is implemented:

| Event | Change | Balance |
|---|---|---|
| Starting | — | 200 |
| Redeems $20 at checkout | −200 | 0 |
| Earns on the $40 paid | +40 | 40 |
| Refund — claw back what it earned | −40 | 0 |
| Refund — **restore what it spent** | **+200** | **200** |

Without that last row the customer pays 200 points for food they never got,
on an order the shop cancelled.

### Refunding a $0 order

There is no Stripe charge behind it, so there is **nothing to refund in money** —
but there are points to restore. The refund path must not assume every order has
a payment to reverse, or staff press refund at 2am and nothing happens at all.

---

## Who can cancel and refund

| | Staff | Manager / Owner |
|---|---|---|
| Cancel an order | **only when an item is out of stock** | yes |
| Scope of a cancel | **the whole order.** No item-level cancels — the customer is asked to place a new order | whole order |
| Refund | follows their own out-of-stock cancel, in full | any order, full or partial |
| Customer asks for a refund | **cannot action it.** It is flagged to the manager | reviews the flag and refunds |
| Name required | **yes, mandatory, on both cancel and refund** | recorded from their own login |

Both roles refund through **the same button in our dashboard**. The manager does
not refund by hand in Stripe — a manual path can drift from our numbers, be
marked done without having happened, or be run twice.

Stripe's refund webhook is consumed anyway, so a refund made directly in Stripe
still reaches our numbers instead of silently breaking reconciliation.

### Why a name is typed

There is **one shared login per shop**, so the system records *"Paterson"*, not
which person. The typed name is the only attribution that exists on the two
actions with money attached. The owner traces an incident by date, time and that
name.

---

## Deliberately not built

| | |
|---|---|
| Item-level cancel and partial refund | whole order only. Revisit if it actually bites |
| Points expiry | none |
| Tiers, birthdays, referrals | out |
| Loyalty on delivery | out — those customers are DoorDash's |
| SMS of any kind | deferred. Order-ready goes by **email plus the in-app status page**, which is the primary channel. Marketing texts deferred too |
| Customer behaviour analytics | deferred to about **March 2027**. Sales, revenue, store performance and new-vs-returning stay |
