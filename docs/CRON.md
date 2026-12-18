# The scheduled jobs

Two, both declared in `vercel.json`.

| Path | Every | What happens if it never runs |
|---|---|---|
| `/api/cron/sweep-orders` | minute | Unpaid orders are never cancelled. The five-minute payment window becomes decorative, abandoned orders pile up, and the kitchen cannot tell a ticket somebody is still paying for from one nobody will collect. |
| `/api/cron/offers` | 5 minutes | A sent offer stops partway and never resumes. Half the list gets it. |

**Neither was scheduled before 18 December.** `vercel.json` contained only
a schema line, so the offers sweep has never run on a timer — offers have
only ever advanced when something else happened to call the route.

## How they are authorised

Both refuse anything without `Authorization: Bearer $CRON_SECRET`, and
refuse everybody if `CRON_SECRET` is unset — an open endpoint that sends
email or cancels orders is worse than one that has to be nudged by hand.
They answer **404**, not 401: an endpoint that says "wrong password" is an
endpoint somebody now knows exists.

Vercel sends that header automatically when a `CRON_SECRET` environment
variable exists on the project. It does (checked 18 December 2026), so
nothing further is needed to wire this up.

## The plan matters

Vercel's **Hobby** plan runs cron jobs **once a day** and allows two of
them. A `* * * * *` schedule on Hobby will not do what it says.

A once-a-day sweep is not useless — it still clears the backlog — but it
makes the five-minute window a lie for up to 24 hours: the customer is
told their order was released, and the kitchen still has the ticket.

If the project is on Hobby, either move to **Pro**, or point an external
scheduler at the same URLs instead:

```
curl -H "Authorization: Bearer $CRON_SECRET" \
  https://shahzadshalalfoods.com/api/cron/sweep-orders
```

cron-job.org and GitHub Actions both do this for nothing. The routes do
not care who calls them, only that the secret is right.

## Checking they ran

Vercel → the project → **Logs**, filtered to the cron paths. A healthy
sweep returns `{"cancelled":0}` most minutes, which is the right answer
when nobody has abandoned a basket.
