import { expect, test, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { ticketXml } from "../../src/lib/printing/epos";

/**
 * The printer, driven exactly as the printer drives it.
 *
 * Server Direct Print is a protocol between a device on a counter and this
 * server, and there is no screen anywhere in it. Nothing in the app can
 * show that it works; the only honest test is to be the printer — post the
 * same form fields the TM-m30III posts, read what comes back, and post the
 * result back the way it does.
 *
 * These run against the real endpoint over real HTTP, with the rows the
 * real thing would read. The one thing not exercised is the paper.
 */

const prisma = new PrismaClient();
const SHOP = "new-brunswick";
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

test.describe.configure({ mode: "serial" });

/** Be the printer: ask for work. */
async function poll(request: APIRequestContext, key: string) {
  const res = await request.post(`/api/print/${SHOP}`, {
    form: { ConnectionType: "GetRequest", ID: key },
  });
  return { status: res.status(), body: await res.text() };
}

/** Be the printer: say how it went. */
async function report(request: APIRequestContext, key: string, ok: boolean, code = "") {
  const xml =
    `<PrintResponseInfo Version="1.00"><response success="${ok}" ` +
    `code="${code}" status="1" battery="0"/></PrintResponseInfo>`;
  const res = await request.post(`/api/print/${SHOP}`, {
    form: { ConnectionType: "SetResponse", ID: key, ResponseFile: xml },
  });
  return res.status();
}

/** A paid order with a ticket already written for it. */
async function queueTicket(orderNumber: string) {
  const user = await prisma.user.upsert({
    where: { email: "printer.tests@example.test" },
    update: {},
    create: {
      name: "Printer Test",
      email: "printer.tests@example.test",
      phone: `+1732555${Math.floor(1000 + Math.random() * 8999)}`,
      role: "CUSTOMER",
    },
  });

  const order = await prisma.order.create({
    data: {
      orderNumber,
      userId: user.id,
      storeSlug: SHOP,
      status: "PAID",
      serviceDay: new Date(),
      subtotalCents: 1299,
      taxCents: 86,
      totalCents: 1385,
      customerNameSnapshot: "Imran",
      customerPhoneSnapshot: "(732) 555-0123",
    },
  });

  const body = ticketXml({
    orderNumber,
    placedAt: "Fri, 11:42 PM",
    customerName: "Imran",
    customerPhone: "(732) 555-0123",
    lines: [{ quantity: 2, name: "Chicken over Rice", options: ["No onions"], note: null }],
    note: null,
  });

  await prisma.printJob.create({ data: { storeSlug: SHOP, orderId: order.id, body } });
  return order.id;
}

let key: string;

test.beforeEach(async () => {
  key = randomBytes(12).toString("hex");
  await prisma.storeSettings.update({
    where: { storeSlug: SHOP },
    data: {
      printerKeyHash: sha256(key),
      printerSeenAt: null,
      printerFault: null,
      printerRejectedAt: null,
    },
  });
  await prisma.printJob.deleteMany({ where: { storeSlug: SHOP } });
});

test.afterAll(async () => {
  await prisma.printJob.deleteMany({ where: { storeSlug: SHOP } });
  await prisma.order.deleteMany({ where: { orderNumber: { startsWith: "PRN-" } } });
  await prisma.user.deleteMany({ where: { email: "printer.tests@example.test" } });
  await prisma.storeSettings.update({
    where: { storeSlug: SHOP },
    data: { printerKeyHash: null, printerSeenAt: null, printerFault: null },
  });
  await prisma.$disconnect();
});

test("an idle kitchen answers the printer with nothing at all", async ({ request }) => {
  const { status, body } = await poll(request, key);
  // Epson's manual is specific: 200, text/xml, zero length. Anything else
  // and the printer logs an error every few seconds for ever.
  expect(status).toBe(200);
  expect(body).toBe("");
});

test("a queued ticket is handed over as ePOS XML", async ({ request }) => {
  await queueTicket("PRN-0001");

  const { status, body } = await poll(request, key);
  expect(status).toBe(200);
  expect(body).toContain("<PrintRequestInfo>");
  expect(body).toContain("<devid>local_printer</devid>");
  expect(body).toContain("PRN-0001");
  expect(body).toContain("2x Chicken over Rice");
  expect(body).toContain("<cut ");
});

/*
 * One at a time is not a performance choice, it is what makes the result
 * POST meaningful — it carries no job id, so two tickets in flight would
 * make "it failed" ambiguous.
 */
test("only one ticket is in flight at a time", async ({ request }) => {
  await queueTicket("PRN-0002");
  await queueTicket("PRN-0003");

  const first = await poll(request, key);
  expect(first.body).toContain("PRN-0002");

  const second = await poll(request, key);
  expect(second.body).toBe("");

  // Confirming the first releases the queue, and the second follows.
  expect(await report(request, key, true)).toBe(200);
  const third = await poll(request, key);
  expect(third.body).toContain("PRN-0003");
});

test("a confirmed ticket is marked printed and never comes back", async ({ request }) => {
  const orderId = await queueTicket("PRN-0004");

  await poll(request, key);
  await report(request, key, true);

  const job = await prisma.printJob.findFirstOrThrow({ where: { orderId } });
  expect(job.printedAt).not.toBeNull();

  expect((await poll(request, key)).body).toBe("");
});

/*
 * The whole point of reading the printer's reply. Out of paper must not
 * consume the ticket: load paper and the order prints, with nobody
 * pressing anything.
 */
test("out of paper keeps the ticket and says so on the manager's screen", async ({ request }) => {
  const orderId = await queueTicket("PRN-0005");

  await poll(request, key);
  await report(request, key, false, "EPTR_REC_EMPTY");

  const job = await prisma.printJob.findFirstOrThrow({ where: { orderId } });
  expect(job.printedAt).toBeNull();
  expect(job.claimedAt).toBeNull();
  expect(job.lastError).toMatch(/paper/i);

  const settings = await prisma.storeSettings.findUniqueOrThrow({ where: { storeSlug: SHOP } });
  expect(settings.printerFault).toMatch(/paper/i);

  // Paper goes in; the same ticket comes round again.
  const again = await poll(request, key);
  expect(again.body).toContain("PRN-0005");

  // And a success clears the warning.
  await report(request, key, true);
  const cleared = await prisma.storeSettings.findUniqueOrThrow({ where: { storeSlug: SHOP } });
  expect(cleared.printerFault).toBeNull();
});

test("the wrong key is answered with silence, not with somebody's orders", async ({ request }) => {
  await queueTicket("PRN-0006");

  const { status, body } = await poll(request, "0".repeat(24));
  expect(status).toBe(200);
  expect(body).toBe("");

  // And the ticket is still there for the real printer.
  expect((await poll(request, key)).body).toContain("PRN-0006");
});

test("a shop with no printer key hands nothing to anybody", async ({ request }) => {
  await prisma.storeSettings.update({
    where: { storeSlug: SHOP },
    data: { printerKeyHash: null },
  });
  await queueTicket("PRN-0007");

  expect((await poll(request, key)).body).toBe("");
});

test("a printer pointed at a shop that does not exist is told so", async ({ request }) => {
  const res = await request.post("/api/print/not-a-shop", {
    form: { ConnectionType: "GetRequest", ID: key },
  });
  // The one case that is NOT answered quietly: a typo in the printer's own
  // settings page, which nothing else would ever surface.
  expect(res.status()).toBe(404);
});

test("polling is what proves the printer is plugged in", async ({ request }) => {
  const before = await prisma.storeSettings.findUniqueOrThrow({ where: { storeSlug: SHOP } });
  expect(before.printerSeenAt).toBeNull();

  await poll(request, key);

  const after = await prisma.storeSettings.findUniqueOrThrow({ where: { storeSlug: SHOP } });
  expect(after.printerSeenAt).not.toBeNull();
});

/*
 * The diagnostics, which exist because the first real setup was impossible
 * to debug from the screen.
 */

test("a printer with the wrong ID is told nothing but the manager is told", async ({ request }) => {
  await poll(request, "ffffffffffffffffffffffff");

  const settings = await prisma.storeSettings.findUniqueOrThrow({ where: { storeSlug: SHOP } });
  // Still refused in silence — the caller learns nothing.
  expect(settings.printerSeenAt).toBeNull();
  // But it is no longer indistinguishable from no printer at all.
  expect(settings.printerRejectedAt).not.toBeNull();
});

test("a shop with no key set records no alarm about a printer it does not have", async ({
  request,
}) => {
  await prisma.storeSettings.update({
    where: { storeSlug: SHOP },
    data: { printerKeyHash: null, printerRejectedAt: null },
  });

  await poll(request, "ffffffffffffffffffffffff");

  const settings = await prisma.storeSettings.findUniqueOrThrow({ where: { storeSlug: SHOP } });
  expect(settings.printerRejectedAt).toBeNull();
});

test("a test ticket prints without anybody having to place an order", async ({ request }) => {
  await prisma.printJob.create({
    data: {
      storeSlug: SHOP,
      orderId: null,
      body: ticketXml({
        orderNumber: "TEST",
        placedAt: "Fri, 11:42 PM",
        customerName: "Test ticket",
        customerPhone: "Nobody is waiting for this",
        lines: [{ quantity: 1, name: "If you are holding this, printing works", options: [], note: null }],
        note: null,
      }),
    },
  });

  const { body } = await poll(request, key);
  expect(body).toContain("TEST");
  expect(body).toContain("printing works");

  await report(request, key, true);
  const job = await prisma.printJob.findFirstOrThrow({ where: { storeSlug: SHOP, orderId: null } });
  expect(job.printedAt).not.toBeNull();
});
