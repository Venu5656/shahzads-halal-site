import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  /* The one precondition the whole suite shares — see global-setup.ts. */
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  /* One worker, locally as well as in CI.
   *
   * These tests share one Postgres, and some of them reach for global state:
   * checkout.spec pauses ordering for the whole shop, and both it and
   * menu.spec mark items sold out. Run in parallel, a file that pauses the
   * kitchen makes an unrelated file in another worker fail, and the failure
   * lands on a different test each run — which reads as flakiness and is
   * really interference.
   *
   * The cost is runtime. The alternative is a suite nobody trusts. */
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    /*
     * Every test starts as somebody who has already picked a shop.
     *
     * A first-time visitor gets the "which shop?" card over the page, which
     * is the point of it — but it also means every test that clicks anything
     * would be clicking through an overlay. Setting the cookie here keeps
     * that one behaviour out of the other hundred and fifty tests.
     *
     * The tests that are ABOUT the card clear these cookies first, which is
     * the honest way round: the unusual state is declared where it matters
     * rather than assumed everywhere.
     */
    storageState: {
      origins: [],
      cookies: ["store=new-brunswick", "store_asked=1"].map((pair) => {
        const [name, value] = pair.split("=");
        return {
          name: name!,
          value: value!,
          domain: "127.0.0.1",
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: false,
          sameSite: "Lax" as const,
        };
      }),
    },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["iPhone 13"] } },
  ],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      /*
       * No menu cache in the suite.
       *
       * Several tests set a dish sold out or unpriced by writing straight to
       * Postgres, which is behind the app's back and busts no tag — so a
       * cached menu would serve them the old rows. See MENU_CACHE_SECONDS
       * in src/lib/menu/queries.ts, which carries the longer note.
       *
       * Overridable on purpose, so the cached path can still be exercised
       * deliberately rather than being unreachable from the suite:
       *
       *     MENU_CACHE_SECONDS=3600 npx playwright test dish-editing
       *
       * which is the run that proves updateTag really does invalidate an
       * unstable_cache entry — the one property this whole layer rests on.
       */
      MENU_CACHE_SECONDS: process.env.MENU_CACHE_SECONDS ?? "0",

      /*
       * A cron secret, so the sweep's own route can be exercised.
       *
       * The route answers 404 to everybody when this is unset, which is the
       * right default and also means the sweep had no test at all until the
       * raw-SQL rewrite gave it one worth having. Local-only and worthless
       * off this machine.
       */
      CRON_SECRET: "e2e-only-cron-secret-not-a-real-one",
      /*
       * A webhook secret, and deliberately no secret key.
       *
       * `stripeConfigured()` reads STRIPE_SECRET_KEY, so the checkout stays
       * on its no-keys path and nothing here ever calls Stripe. What this
       * does enable is /api/stripe/webhook/owner-a, which lets the suite
       * mark an order paid the way production does — signature check,
       * duplicate-event table, points settlement — instead of reaching
       * past it into the database.
       */
      /*
       * NO SECRET KEYS, blanked rather than merely absent.
       *
       * Next loads .env, and a developer with a real Stripe key in theirs
       * would send this suite to checkout.stripe.com and watch it time out
       * — which is exactly what happened the first time a key was added.
       * The suite must not depend on what somebody happens to have
       * configured locally, so it states the absence rather than assuming
       * it.
       *
       * With no key the checkout stays on its no-keys path and nothing
       * here ever calls Stripe.
       */
      STRIPE_SECRET_KEY_OWNER_A: "",
      STRIPE_SECRET_KEY_OWNER_B: "",

      /*
       * Owner A's webhook endpoint, though — that is what lets the ordering
       * suite mark an order paid the way production does: signature check,
       * duplicate-event table, points settlement. Owner B's is deliberately
       * left unset, so the suite also proves the other endpoint stays shut.
       */
      STRIPE_WEBHOOK_SECRET_OWNER_A: "whsec_e2e_only_not_a_real_secret",
      /* Mail goes to .mail/outbox.jsonl, where the tests can read it. */
      EMAIL_TRANSPORT: "outbox",
      /*
       * No live polling during the suite.
       *
       * These tests drive the exact three screens that now keep themselves
       * current, and a refresh landing mid-assertion detaches the element
       * Playwright was holding. The failure lands on a different test each
       * run and reads as flakiness, which is the most expensive kind of
       * bug to chase — this project has already lost an afternoon to one.
       *
       * Read at build time by src/lib/live.ts, so the suite exercises the
       * same code with its timers switched off rather than a second
       * version of the pages.
       */
      NEXT_PUBLIC_LIVE_REFRESH_MS: "0",
    },
  },
});
