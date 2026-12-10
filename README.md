# Shahzad's Halal Food — ordering platform

Online ordering for Shahzad's Halal Food, 152 Easton Ave, New Brunswick, NJ.
Pickup only, paid online. Next.js (App Router) + TypeScript + Tailwind +
PostgreSQL/Prisma, deployed to Vercel.

The marketing homepage from the old static site is preserved exactly as it was —
same markup, same stylesheet, same animations. See
[Homepage port](#the-homepage-port) before touching it.

**Status: phase 3 of 8 (menu and cart).** The real menu is live with real
prices, options and a working cart. Checkout — taking the money — is phase 4,
so nothing can actually be paid for yet. See [OPEN-QUESTIONS.md](OPEN-QUESTIONS.md) for what I need from
you.

## Local setup

Requires Node 22+ and any Postgres 14+. Docker is optional — see below.

```bash
npm install
cp .env.example .env          # then fill in what you have
openssl rand -base64 32       # paste into AUTH_SECRET in .env — required
createdb shahzads             # needs Postgres running; see options below
npx prisma migrate deploy     # create the schema
npm run db:seed               # 4 categories, 14 items, 6 sauces
npm run dev                   # http://localhost:3000
```

Open **http://localhost:3000**, not `127.0.0.1:3000` — the Next dev server
blocks its own dev resources on a different host, which leaves the page
unhydrated and the menu grid empty.

### Deploying

`npm run build` applies pending migrations before it compiles, so a deploy
brings its own schema with it. That ordering is the point: the three shops'
prices live in a table the menu now queries, and code that reaches for a table
the database does not have yet takes the menu down. Doing it in the build
means a failed migration fails the build, and the previous deployment keeps
serving.

It also means a deploy pointed at a database applies that branch's migrations
to it. Deploy from `main`.

After a deploy that adds dishes, fill in what each shop charges:

```bash
npm run store:prices -- --dry-run   # show what would change
npm run store:prices                # write it
```

That seeds shop prices from `scripts/data/doordash-menu.tsv`, never
overwriting a price somebody set in the manager. It is a starting point, not a
feed — see the header of `scripts/store-prices.mjs`.

### Getting a Postgres

**Homebrew (simplest on a Mac):**

```bash
brew install postgresql@16
brew services start postgresql@16
createdb shahzads
# DATABASE_URL="postgresql://$USER@localhost:5432/shahzads?schema=public"
```

Your macOS username is the database superuser and there is no password, which
is why the URL has no `:password` in it.

**Docker (matches production more closely, and is what CI uses):** install
Docker Desktop (`brew install --cask docker`, then launch it once), then:

```bash
npm run db:up                 # docker compose up -d db
# DATABASE_URL="postgresql://shahzad:shahzad@localhost:5432/shahzads?schema=public"
```

Note that `pip install docker` installs a Python client library, not Docker
itself — it will not give you the `docker` command.

## Scripts

| Command | What it does |
|---------|--------------|
| `npm run dev` | Dev server with hot reload |
| `npm run build` / `npm start` | Production build / serve it |
| `npm run lint` | ESLint (Next core-web-vitals + TypeScript rules) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright end-to-end tests (builds first) |
| `npm run db:up` / `db:down` | Start / stop the Docker Postgres |
| `npm run db:migrate` | `prisma migrate dev` |
| `npm run db:seed` | Seed the menu (idempotent) |
| `npm run db:studio` | Prisma Studio, a GUI over the database |

## Environment variables

Copy `.env.example` to `.env` and fill in. Never commit `.env`. `DATABASE_URL`
and `AUTH_SECRET` are needed today; the rest land in later phases.

| Variable | Needed by | Notes |
|----------|-----------|-------|
| `DATABASE_URL` | now | Postgres connection string |
| `NEXT_PUBLIC_SITE_URL` | now | Absolute links; also decides whether cookies are marked Secure |
| `AUTH_SECRET` | now | **Required.** `openssl rand -base64 32`. Changing it signs everyone out |
| `TWILIO_*` | later | Order-ready texts, once A2P 10DLC registration is approved |
| `STRIPE_*` | phase 4 | Payments and webhook signature verification |
| `RESEND_API_KEY`, `RECEIPT_FROM_EMAIL` | now (optional) | Real email sending. Leave empty in development and mail goes to `.mail/outbox.jsonl` |
| `EMAIL_TRANSPORT` | optional | Force `outbox` or `resend` |
| `PRINT_AGENT_TOKEN` | phase 6 | Shared secret for the in-store printer |
| `SEED_OWNER_EMAIL`, `SEED_OWNER_PHONE`, `SEED_OWNER_PASSWORD`, `SEED_OWNER_NAME` | optional | Creates the first OWNER account when seeding. The email is required when the phone is set — it is the login |

## Project layout

```
src/app/                 App Router pages
  layout.tsx             <html>/<body>, metadata, global stylesheet
  page.tsx               the homepage markup (ported 1:1)
  globals.css            Tailwind + the original homepage stylesheet
src/app/(auth)/          signup, login, check-email, verify, forgot/reset password
src/app/account/         the customer's own account page
src/app/admin/           manager area (placeholder, role-gated)
src/proxy.ts             optimistic cookie check (Next 16's renamed middleware)
src/components/home/     homepage behaviour (client components)
src/components/auth/     signup, login, forgot/reset password, resend forms
src/components/ui/       form fields, buttons, headers shared by new pages
src/lib/menu/            menu queries and the pricing rules
src/lib/orders/          server-side quoting, order state machine, order numbers
src/lib/cart/            cart store, persistence and server actions
src/lib/auth/            sessions, password hashing, login limits, emailed links, validation
src/lib/email/           mail transports (dev outbox / Resend) and templates
src/lib/                 hours, menu data, money, Prisma client
prisma/schema.prisma     the data model
prisma/seed.ts           idempotent menu seed
tests/unit/              Vitest
tests/e2e/               Playwright
legacy/index.html        the original static site, kept for reference
public/img, public/fonts self-hosted assets (unchanged)
```

## The homepage port

The homepage has to keep looking and animating exactly as it did, so it was
ported rather than rewritten:

- **`src/app/globals.css`** contains the original `<style>` block verbatim, with
  only the font and image URLs rebased to `/fonts` and `/img`. It lives in a
  `legacy` cascade layer declared between Tailwind's `base` and `components`
  layers — Tailwind's reset cannot override the homepage, and Tailwind utility
  classes still win on every new page. **Do not rewrite this into utilities.**
  Two preflight rules that the original relied on browser defaults for (`svg`
  display and `sub`/`sup` alignment) are restored at the end of that file,
  scoped to the two elements that need them.
- **`src/app/page.tsx`** holds the markup. The containers the script fills
  (`#tabs`, `#grid`, `#sauceBtns`, `#sauceInfo`, `#days`, `#dialSvg`) are
  rendered empty, exactly as they were in the static page, so React never
  fights the script over that DOM.
- **`src/components/home/HomeInteractions.tsx`** is the original script, split
  into effects and given the cleanup React needs. Ember canvas, orbit, marquee,
  card tilt, sauce picker and the live hours dial all behave as before.
- The menu grid and sauce picker are fed from `src/lib/menu-data.ts`, which is
  also what the database seed reads — so the homepage and the database can
  never drift. Phase 3 swaps that prop for a database query.

Verified during phase 1: rendering the ported page and the original
side by side at 1280px and 390px produces identical document heights and
identical geometry for every section, with the only pixel differences being the
live clock and the phase of the auto-advancing animations.

The "Order now" buttons still point at DoorDash. They switch to our own
checkout in phase 4.

## The menu and the cart

53 dishes, transcribed from the printed menu in the shop — names, prices and
section names exactly as the board reads them. The rules from
`menu prices/rules.txt` are modelled as option groups:

| Rule | How it is modelled |
|------|--------------------|
| Free sauce on platters and gyros, up to 3 | `sauce-choice`, min 0 max 3, all options 0¢ |
| No free sauce on fries, rings and sides | those items simply do not carry the group |
| Extra protein $3, fries $2, pita $2, no salad $2 | `platter-extras`, multi-select |
| Spicy rice, free | `rice-style`, required, both options 0¢ |
| Add Fries & Soda | `meal-deal-gyro` at $5 on a gyro, `meal-deal-sandwich` at $4.99 on a sandwich — the board prices them a penny apart |
| Wings 6/12/18/21 pc at $9.99/$17.99/$26.99/$31.99 | `wing-size`, required, priced as the **difference** from the 6 pc base |
| Seven wing sauces, pick one | `wing-sauce`, required |
| Falafel 4 Pc / 8 Pc, fries and rings Sm / Lg | `falafel-size`, `side-size` |
| Any sauce on the side, 75¢ | `extra-sauce`, on platters and gyros only |
| A sauce with anything else | The **Extra Sauces** section — six at 75¢, orderable on their own |
| Beverages | Water and Soda $1.99, Snapple $2.99; a soda asks which of the four |
| Desserts & Sweets | Five, $3.49–$5.99 |
| No salad | Free — removing something never costs anything |
| Instructions box | 200-character note per line |
| Pickup in 20 minutes | `PICKUP_LEAD_MINUTES`, counted from **confirmation**, not payment |

A size is an **option group, not a second item**, so each dish keeps one card,
one photo and one price that moves as you choose.

Where the board names a dish only by its protein — the GYROS section lists
"Chicken", "Lamb", "Beef Chapli" — the card carries its section above the name,
so the All view is not a guessing game.

### The photography

Every dish that has one uses a **cutout on transparency**, sitting straight on
the dark card with no tile behind it, so the food is the only thing on screen
with an edge. Source cutouts live in `menu prices/cutout/`; the build copies
them to `public/img/menu/cutout/` as WebP with alpha, trimmed to the dish and
re-centred on one square canvas so the cards line up however tightly a given
photo was cut. That conversion takes the set from 43 MB to 3.5 MB.

Because the images are cutouts, the photo areas use `object-fit: contain` with
a little padding rather than `cover` — there is no background to crop into, and
cropping would just clip the dish.

Thirteen dishes have no cutout yet and show a branded tile instead of borrowing
a picture of something else: Chapli Kabab Mix, 2 Pc Fish Pita, Mix Chapli,
Masala Fries, Curly Fries, Salad, Pita Bread, 6 Pc Chicken Tenders, the four
cakes, and Gulab Jamun. Beverages and Extra Sauces use drawn tiles by design.

### The homepage is a taste, not a copy

Now that `/menu` exists, the homepage shows **four featured dishes** and a link
to the rest, with the sauces section above it. The card markup, the tilt and
the scroll reveal are the original ones; only the contents and the ordering
changed. Which four is `FEATURED_SLUGS` in `src/lib/menu-data.ts`.

All the food photography on the homepage — the hero plate, the three orbiting
dishes and the signature shot — is the owner's official studio set from
`menu prices/`. The legacy dark gradient over the signature photo is turned off
in `globals.css`, since it was drawn for dark photos and smears a white one.

### Where the prices live

`src/lib/menu-data.ts` is the source of truth, and the seed writes it into the
database. Everything the customer sees is then read from the database, so when
the manager area can edit prices (phase 7) nothing else has to change.

### Pricing is computed in one place

`src/lib/menu/pricing.ts` is pure: it takes an item, the chosen option ids and
a quantity, and returns either a price or every rule that was broken. The same
function runs while you tick boxes, in the cart, and — this is the point — on
the server at checkout, against rows read fresh from the database. The
browser's arithmetic is a preview; the server's is the price.

### The cart

- Slide-over panel, item count in the header, editable quantities and options.
- **Logged out** it lives in `localStorage`; **signed in** it lives in the
  database and follows you to another device.
- Signing in **folds the guest cart into the stored one** rather than dropping
  it — including when you log in mid-session, which is the case that is easy to
  get wrong.
- A line that stops pricing (sold out, an option withdrawn) is flagged in the
  panel and refused by the server, rather than failing at checkout.

## Checkout and payments (phase 4, in progress)

**Checkout is built.** The page at `/checkout` is signed-in only, reads the
cart from the database, and re-prices every line against the live menu before
showing a total. Nothing the browser says about money is trusted.

It refuses, with an explanation and a way forward, when: the cart is empty, the
kitchen is closed, it is past the **2:40 AM** cut-off, the owner has paused
ordering, the total is below what a card can charge, or something on the menu
changed while the customer was deciding.

Pickup is **ASAP only** — quoted as about 20 minutes after the kitchen
confirms, not after the payment clears. No tips are collected.

Sales tax is **6.625% on everything except bottled water**, which New Jersey
exempts. Taxability is per item, and tax is rounded once over the taxable
subtotal — the way a register does it — so the printed total can never drift
from the sum of its lines.

**What is left:** the card form itself. Card, **Apple Pay** and **Google Pay**
all arrive once the restaurant's Stripe keys are in the environment; until then
the payment step says so plainly rather than rendering a form that cannot work.
Owner setup steps: [docs/OWNER-PAYMENT-SETUP.md](docs/OWNER-PAYMENT-SETUP.md).

**PayPal is deliberately not offered.** Stripe's PayPal payment method is not
available to US-based merchants — Stripe supports it for businesses in the EU
(except Hungary), Liechtenstein, Norway, the UK and Switzerland. Adding it
through PayPal's own SDK would mean a second merchant account, a second
webhook, a second refund path and reconciling two sets of books every month,
for a payment method that Apple Pay and Google Pay already cover on the phone
where these orders actually get placed. The `PAYPAL` value stays in the
`PaymentMethod` enum so the decision can be reversed without a migration.

Apple Pay additionally needs a verified domain serving a file Apple checks —
see OPEN-QUESTIONS.md. It cannot be verified on localhost, so it is the last
thing to switch on.

## Accounts and login

Accounts are an **email address and a password**. Signing up does not log you
in: the account is created unverified, a link goes to the address, and only
opening that link makes the account usable. You can then log in with **either
the address or the mobile number**, because people remember whichever they gave
us.

Note what this does and does not prove. The email address is proved — someone
received mail there and opened the link. The mobile number is not: it is
collected because the kitchen needs to call about a pickup, and `phoneVerified`
stays `false` on every account. When A2P 10DLC registration clears, SMS
verification slots on top and flips that flag; nothing else has to change.

### The screens

| Route | What it does |
|-------|--------------|
| `/signup` | Name, email, number, password, terms, separate marketing opt-in |
| `/check-email` | "We sent you a link" — shown after signup and after asking for a reset |
| `/verify-email?token=…` | Opens a verification link. Single use |
| `/login` | Email **or** number + password. Log in / Sign up switch |
| `/forgot-password` | Asks for an address and emails a reset link |
| `/reset-password?token=…` | Choose a new password. Single use, one hour |
| `/account` | Edit details, change email, change number, change password, log out everywhere |
| `/admin` | Manager area. Placeholder, but already behind the role check |
| `/legal/terms`, `/legal/privacy` | Draft policies — see OPEN-QUESTIONS.md |

The homepage header gains **Log in** and **Sign up**, or the customer's name
when signed in; on phones they live in the burger drawer.

### How it is kept safe

- **Passwords are hashed with scrypt** (Node's own, no native dependency):
  random salt per password, 64MB of memory per hash, and the parameters stored
  alongside so they can be raised later. Old hashes are upgraded automatically
  the next time that person logs in.
- **Sessions live in the database.** The browser holds a random token; we store
  only its SHA-256. "Log out of all devices" and changing the password both
  delete the rows, so a stolen cookie stops working immediately.
- **Login tells you nothing you didn't already know.** A wrong password and an
  unknown number give the identical message, and an unknown number still costs
  a full scrypt hash so the response time doesn't give it away either.
- **Brute force is capped:** 8 failed attempts freeze a number for 15 minutes,
  30 failures freeze an IP. Only failures count, and IPs are stored hashed.
- **Weak passwords are refused at sign-up** — under 8 characters, the obvious
  ones, or the customer's own phone number. No forced symbols: length is the
  rule that actually matters.
- **Changing the phone number needs the current password**, so someone with a
  borrowed unlocked phone cannot move the account to their own number.
- **Emailed links are stored only as a SHA-256**, like sessions, so a database
  dump cannot verify an address or reset a password. Each link is single-use —
  spending one is a conditional `UPDATE`, so a mail client that prefetches the
  URL cannot burn it before the human clicks — and issuing a new one retires
  any still in flight.
- **Neither email form says who has an account.** Signing up with a taken
  address, and asking to reset an address that has none, both land on the same
  "check your email" screen. A taken address gets no new account; an unverified
  one gets its link re-sent, which is almost always the same person trying again.
- **Link sending is capped**: one per purpose per minute, five to an address per
  hour, twenty per IP per hour. The cooldown is per purpose, so asking to reset
  a password right after signing up is not met with silence.
- **Using a reset link signs out every device** — the point of resetting after
  someone else has been in the account — and so does moving an account to a new
  address.
- **A new address is never switched in on the spot.** It is parked in
  `pendingEmail` and mail keeps going to the old one until the link is opened,
  so a typo cannot lock anyone out of their own account.
- **Every server action re-checks the session and validates its own input** with
  Zod. The proxy (`src/proxy.ts`, Next 16's renamed middleware) only does a fast
  cookie check; the real gate is `src/lib/auth/dal.ts`.
- Non-staff get a **404** on `/admin`, not a 403 — the manager area does not
  advertise that it exists.

### Email in development

You do not need a mail account to work on any of this. With `RESEND_API_KEY`
empty, every message is written to `.mail/outbox.jsonl` (gitignored) and its
link is printed to the terminal running `npm run dev`:

```
[mail:verify] to sam@example.com — Confirm your email — Shahzad's Halal Food
[mail:verify] http://localhost:3000/verify-email?token=…
```

Paste that into the browser and the flow continues. The end-to-end tests read
the same file, which is how they follow real links out of real emails without a
network. `EMAIL_TRANSPORT=outbox|resend` forces one either way.

For real sending, set `RESEND_API_KEY` and a `RECEIPT_FROM_EMAIL` at a domain
verified with the provider. Until SPF, DKIM and DMARC are set up on that domain,
expect mail to land in spam — see OPEN-QUESTIONS.md.

### Forgotten passwords

Self-service: **Forgotten your password?** on the login screen emails a link
that lasts an hour. To fix one by hand instead:

```bash
npm run db:studio     # find the user, clear passwordHash
```

An account with no `passwordHash` cannot log in at all, so clearing it locks the
account until a new password is set.

### Making yourself the owner

Sign up normally, then promote yourself:

```bash
psql shahzads -c "UPDATE \"User\" SET role = 'OWNER' WHERE email = 'you@example.com';"
```

Or create the account straight from the seed:

```bash
SEED_OWNER_EMAIL="you@example.com" SEED_OWNER_PHONE="+1XXXXXXXXXX" \
  SEED_OWNER_PASSWORD='choose something long' npm run db:seed
```

## Testing

```bash
npm test          # item pricing and option rules, tax, hours, menu data, passwords, limits
npm run test:e2e  # homepage, plus sign-up/login/profile/lockout end to end
```

The end-to-end tests sign up and log in for real against your database, using
fictional 555-01xx numbers that they clean up afterwards.

End-to-end runs against a production build on port 3100, in desktop Chromium and
an iPhone 13 (WebKit) profile.

## Deployment

Not wired up yet — phase 8. The plan: Vercel for the app, Neon or Supabase for
Postgres, with a staging environment that mirrors production and uses Stripe and
Twilio test credentials.

## Conventions

- **Money is always integer cents.** Never floats, never dollar strings in the
  database. Formatting happens at the edge (`src/lib/money.ts`).
- **Timestamps are stored in UTC** and rendered in America/New_York.
- **Order history is immutable**: names, prices and chosen options are
  snapshotted onto the order, so editing the menu never rewrites a past order.
- **Every input is validated server-side with Zod**, on both route handlers and
  server actions, and every one of them re-checks the session and role.
- **The legacy stylesheet owns some very plain class names.** Its menu grid was
  renamed to `.menu-grid` because `.grid` collided with Tailwind's own `grid`
  utility and silently gave any grid on the site 270px columns. If a Tailwind
  utility ever behaves strangely, check `globals.css` for a class of that name.
