import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

/**
 * The sweep that cancels orders nobody paid for.
 *
 * Untested until now, which was fine while it was four lines of Prisma and
 * stopped being fine when it became raw SQL. It is one UPDATE rather than a
 * Prisma `updateMany` because Prisma wraps every updateMany in
 * BEGIN/UPDATE/COMMIT and Prisma Postgres bills per statement — three
 * operations every five minutes, forever, to cancel nothing on most runs.
 *
 * Writing it by hand cost something though, and that is what these tests
 * guard. `expiresAt` is a naive timestamp holding UTC and a JS Date binds as
 * timestamptz, so a bare comparison reads the column in the SERVER's timezone
 * and moves the cutoff by that offset — on the dev database, five hours. The
 * bug that shape produces is not a crash: it is a sweep that quietly only
 * collects orders which expired hours ago, which nobody would notice because
 * the number it returns still looks plausible.
 *
 * So the assertion that matters is the ONE-MINUTE pair below. A margin that
 * tight fails under the broken comparison and passes under the right one; an
 * hour either side would prove nothing.
 */

const prisma = new PrismaClient();

test.describe.configure({ mode: "serial" });

const SECRET = "e2e-only-cron-secret-not-a-real-one";

const WHO = {
  desktop: { email: "sweep-201@example.test", phone: "+12015550901", tag: "D" },
  mobile: { email: "sweep-973@example.test", phone: "+19735550901", tag: "M" },
} as const;

function who() {
  return WHO[test.info().project.name as keyof typeof WHO] ?? WHO.desktop;
}

const no = (tag: string, name: string) => `SWEEP-${tag}-${name}`;

async function wipe() {
  const { email } = who();
  await prisma.order.deleteMany({ where: { user: { email } } });
  await prisma.user.deleteMany({ where: { email } });
}

async function seed(expiresAt: Date | null, status: "PENDING_PAYMENT" | "PAID", name: string) {
  const { email, phone, tag } = who();
  const user =
    (await prisma.user.findUnique({ where: { email }, select: { id: true } })) ??
    (await prisma.user.create({
      data: { name: "Sweep", email, phone, role: "CUSTOMER" },
      select: { id: true },
    }));

  return prisma.order.create({
    data: {
      orderNumber: no(tag, name),
      userId: user.id,
      status,
      storeSlug: "new-brunswick",
      serviceDay: new Date(),
      subtotalCents: 1000,
      taxCents: 66,
      totalCents: 1066,
      customerNameSnapshot: "Sweep",
      customerPhoneSnapshot: phone,
      expiresAt,
    },
    select: { orderNumber: true },
  });
}

test.beforeEach(wipe);

test.afterAll(async () => {
  await wipe();
  await prisma.$disconnect();
});

test("cancels what expired and leaves what has not, to the minute", async ({ request }) => {
  const now = Date.now();
  const { tag } = who();

  await seed(new Date(now - 60_000), "PENDING_PAYMENT", "expired");
  await seed(new Date(now + 60_000), "PENDING_PAYMENT", "pending");
  await seed(new Date(now - 60_000), "PAID", "paid");
  await seed(null, "PENDING_PAYMENT", "nullexp");

  const response = await request.get("/api/cron/sweep-orders", {
    headers: { authorization: `Bearer ${SECRET}` },
  });
  expect(response.status()).toBe(200);

  const rows = await prisma.order.findMany({
    where: { orderNumber: { startsWith: `SWEEP-${tag}-` } },
    select: { orderNumber: true, status: true, cancelledAt: true, expiresAt: true },
  });
  const by = Object.fromEntries(rows.map((r) => [r.orderNumber, r]));

  // A minute past its window: gone, and it says when.
  const expired = by[no(tag, "expired")]!;
  expect(expired.status).toBe("CANCELLED");
  expect(expired.cancelledAt).not.toBeNull();
  // The window is cleared too, so a second sweep cannot match it again.
  expect(expired.expiresAt).toBeNull();

  // A minute short of it: untouched. This is the assertion the timezone bug
  // fails, and it fails the other way round — the expired one survives.
  expect(by[no(tag, "pending")]!.status).toBe("PENDING_PAYMENT");

  // Paid, so there is money involved and the sweep has no business here even
  // though its window is long past.
  expect(by[no(tag, "paid")]!.status).toBe("PAID");

  // No window at all is not an expired window.
  expect(by[no(tag, "nullexp")]!.status).toBe("PENDING_PAYMENT");
});

test("refuses anybody without the secret", async ({ request }) => {
  const { tag } = who();
  await seed(new Date(Date.now() - 60_000), "PENDING_PAYMENT", "guarded");

  const attempts: Record<string, string>[] = [
    {},
    { authorization: "Bearer wrong" },
    // The right secret with no scheme — a plausible typo, still refused.
    { authorization: SECRET },
  ];
  for (const headers of attempts) {
    // 404 rather than 401: an endpoint that says "wrong password" is an
    // endpoint somebody now knows exists.
    const response = await request.get("/api/cron/sweep-orders", { headers, failOnStatusCode: false });
    expect(response.status()).toBe(404);
  }

  // And nothing was swept by any of them.
  const row = await prisma.order.findUniqueOrThrow({
    where: { orderNumber: no(tag, "guarded") },
    select: { status: true },
  });
  expect(row.status).toBe("PENDING_PAYMENT");
});
