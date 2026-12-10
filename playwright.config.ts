import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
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
  },
});
