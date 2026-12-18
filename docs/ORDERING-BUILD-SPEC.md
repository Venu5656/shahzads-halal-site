# Build spec — our own ordering, loyalty and the dashboards

The plan for the expanded scope, written before the go-ahead so that the day it
arrives nothing has to be re-derived.

**Status: no code written.** The rules are settled — see
[`LOYALTY-RULES.md`](LOYALTY-RULES.md), which is the source of truth for the
loyalty and refund engine. The owner is creating the Stripe account. Nothing
else is outstanding.

---

## 1. The flow, as settled

1. Customer opens the site, picks a shop.
2. One popup, two questions: **shop**, then **takeout or delivery**.
3. **Delivery** → straight to that shop's DoorDash ordering link. We do nothing
   further. Those customers, their data and their refunds live in DoorDash and
   are the owner's business, not ours.
4. **Takeout** → stays on our site end to end: menu, customisations, Stripe
   payment, order tracking, and the email when it is ready.
5. Guest checkout exists, but signup is pushed hard and kept to the fewest
   possible steps — nobody fills a ten-field form at 2am.
6. **Loyalty is a points system**, pickup only. 1 point per $1, redeem at 100+
   for 10% back. Full rules in [`LOYALTY-RULES.md`](LOYALTY-RULES.md).
7. **No online refunds by the customer.** Staff cancel out-of-stock orders and
   that refunds; anything a customer asks for is flagged to the manager.
8. **One shared login per shop.** Staff see that shop's orders and nothing else,
   and type their name on a cancel or a refund.
9. Tax stays 6.625%, applied **after** any loyalty discount.

Dropped from scope: the ten-visits alternative, item-level cancels, SMS of any
kind, and customer behaviour analytics (revisit ~March 2027).

---

## 2. The schema work that gates everything

Five changes, each verified against `prisma/schema.prisma`. The first three are
not features — nothing else can be built on top of them.

### 2.1 `Order` has no store

`StorePrice` and `PriceChange` both carry a `storeSlug`. **`Order` does not.**
Today an order is not attached to a shop at all.

Everything depends on this column: the staff screen filters by it, revenue by
shop reads it, and reconciliation is meaningless without it.

Non-nullable, no default — a default would silently file an order under the
wrong kitchen, which is the exact bug `stores.ts` exists to prevent. There are
**0 orders in production**, so the backfill is free. **Doing this later is
expensive; doing it first costs nothing. It goes first.**

### 2.2 There is no `STAFF` role

`Role` is `CUSTOMER | MANAGER | OWNER`. The kitchen screen needs a fourth that
sees one shop's order queue and nothing else — not prices, not the dashboard,
not other shops.

`User` also needs a `storeSlug`, null for `OWNER` and `MANAGER`, set for `STAFF`.
That column *is* the permission boundary, so it is worth getting right once.

### 2.3 `StoreSettings` is a single global row

Keyed `id = "store"`, one row. "Kitchen is slammed" therefore pauses **all three
shops at once**, and `hoursOverrides` and `taxRatePpm` are shared.

Three shops need three rows. This touches every existing read of the table, so
it is a migration with real blast radius rather than an added column.

### 2.4 `Order` has nowhere to put a discount

Today: `subtotalCents`, `taxCents`, `tipCents`, `totalCents`, `refundedCents`.
**No discount column.** The reward lands here, and tax is computed on the
subtotal *after* it, so this is not cosmetic — it is part of the money
arithmetic.

### 2.5 Loyalty, modelled the way consent already is

The repo already has the right pattern in `ConsentEvent`: an append-only ledger
with cached state columns beside it. Loyalty matches it exactly, because
"why does this customer have 90 points" has to be answerable, and a bare counter
cannot answer it.

- `LoyaltyEvent` — append-only. One row per earn, per spend, per clawback, per
  restore, each carrying the order it came from.
- A cached balance on `User`, rebuildable from the ledger at any time.

**A refund writes two rows, not one** — a clawback of what was earned and a
restore of what was spent. That is the single most likely thing to be got wrong;
see the worked ledger in [`LOYALTY-RULES.md`](LOYALTY-RULES.md).

Never compute a balance live from `Order` alone. The rules will change, and a
balance that silently reinterprets history is worse than no balance.

---

## 3. The service day

`src/lib/hours.ts` closes at hour **27** — 3am the next morning. An order at
1:30am Saturday belongs to Friday's service day.

Choosing points over visits removed the sharp edge here: there is no longer a
"one visit per service day" rule that could disagree with the dashboard. What
remains is reporting — sales by service day — and it still needs **one exported
`serviceDayOf(instant)`** used everywhere, with the service day **stored on the
order** at creation rather than recomputed. Recomputation goes wrong the first
time the hours change.

---

## 4. Tax

`src/lib/money.ts` has `applyRatePpm(cents, ratePpm)` with half-up rounding and
`NJ_SALES_TAX_PPM = 66_250`. That primitive is all that exists. **The checkout
code that aggregates tax over a basket was never built** — it is part of this
scope, not something already done.

Parts-per-million rather than basis points because 6.625% is 662.5 basis points,
which is not an integer. Rounded once over the taxable subtotal, not per line.
Bottled water is the only exempt item.

**Order of operations: discount first, then tax on what remains.** A merchant
discount reduces the taxable receipt. Worth the accountant confirming, since
getting it wrong is a liability rather than a preference.

NJ's Urban Enterprise Zone reduced rate does **not** apply to prepared food, so
New Brunswick being in a UEZ changes nothing. Full 6.625% is correct and is what
is already modelled.

---

## 5. Day-one dashboard

Sales and operations only. Each answers a question that gets asked out loud, and
each reads cleanly off the order table:

- Sales by shop, by service day
- Order count and average order value
- Card money taken vs orders recorded — the reconciliation line
- Kitchen speed: accepted → ready
- Cancellations, and the refund queue awaiting the manager
- Pickup vs delivery demand (delivery = click-throughs to the DoorDash link)
- Points earned and rewards redeemed
- New vs returning customers

Deferred to about **March 2027**, because they say nothing at low volume: cohort
retention, RFM segmentation, walk-in attribution. Not collected-then-ignored —
the order data they need is captured from day one regardless.

---

## 6. Build order

Nothing here is blocked. Foundation first, because everything sits on it:

1. `Order.storeSlug`, the service-day column and `serviceDayOf()`
2. `STAFF` role, `User.storeSlug`, the permission boundary **and its tests**
3. Per-store `StoreSettings`
4. `Order.discountCents` and tax aggregation over a basket
5. Stripe checkout and the webhook, through to `PAID`
6. The two-question popup and the DoorDash hand-off
7. Staff order screen: accept → ready → picked up, plus cancel with a name
8. The `LoyaltyEvent` ledger, then the rule engine on top of it
9. Refunds: the shared button, the manager's flagged queue, the Stripe refund
   webhook, and the $0-order path
10. The dashboard

Staff screen gets **accept → ready → picked up**. `PREPARING` stays in the enum
but is dropped from the UI — fewer taps at 2am.

The order status page polls, since email is the only push channel now and nobody
refreshes email while standing at the counter.

---

## 7. Accounts, verified against production

| | State |
|---|---|
| Database | **live** (0 orders) |
| Domain / site URL | **live** |
| Customer email (Resend) | **live** |
| **Stripe** | **absent** — owner is creating it now |
| Twilio | absent, and **no longer on the critical path** — SMS is deferred |

Walkthrough for the one that matters:
[`OWNER-PAYMENT-SETUP.md`](OWNER-PAYMENT-SETUP.md), steps 1 and 2. Developer
role, and business activation can be skipped until just before the first real
charge.

Deferring SMS removed the only item with a clock on it. **Stripe is now the only
account gating launch.**

---

## 8. Still open, owner-side

- **EIN** — only matters when SMS resumes
- **Legal business name and authorised representative** — needed at Stripe
  activation, before the first real charge
- **Sayreville and Paterson phone numbers** — both shops still show none,
  because DoorDash lists one number for both and it cannot be right for either
- **The signed DoorDash direct-ordering agreement** — worth reading its steering
  terms before the buttons point at our own checkout
- Three tablets, one per shop — the owner's investment
