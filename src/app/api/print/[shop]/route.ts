import { isStoreSlug } from "@/lib/stores";
import { printRequestInfo, readPrintResult } from "@/lib/printing/epos";
import {
  notePrinterRejected,
  pollForWork,
  printerBelongsTo,
  recordPrintResult,
  touchPrinterSeen,
} from "@/lib/printing/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The kitchen printer, asking.
 *
 * Epson's Server Direct Print turns printing inside out: there is no
 * connection from here to the printer and there never is one. The printer
 * posts to this URL every few seconds for as long as it is switched on,
 * and we answer with a ticket or with nothing. That is what makes printing
 * possible at all from a serverless function with no route into the shop's
 * network — and it is why the kitchen still gets its paper when the tablet
 * is asleep, the browser is closed, or nobody has touched the screen in an
 * hour.
 *
 * Two kinds of post arrive here, told apart by `ConnectionType`:
 *
 *   GetRequest  — "anything for me?"  Answered with one ticket, or empty.
 *   SetResponse — "here is how that went."  Answered with empty.
 *
 * **The URL is not the credential.** The shop is in the path so the printer
 * at Paterson cannot be handed New Brunswick's orders, but the proof is the
 * key in the body. A URL ends up in browser history, in screenshots of the
 * printer's settings page, and in request logs; a form field does not.
 *
 * Everything that can go wrong answers 200 with an empty body, because the
 * alternative is a device on a shop counter retrying an error every five
 * seconds for a year. The one exception is an unknown shop, which is a
 * misconfiguration somebody needs to see.
 */

/** Idle. The exact shape Epson's manual specifies for "nothing to print". */
function nothingToPrint(): Response {
  return new Response("", {
    status: 200,
    headers: { "content-type": "text/xml; charset=utf-8", "content-length": "0" },
  });
}

function ticketResponse(xml: string): Response {
  return new Response(xml, {
    status: 200,
    headers: { "content-type": "text/xml; charset=utf-8" },
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ shop: string }> }) {
  const { shop } = await params;

  // A path that is not one of our three shops is somebody's typo in the
  // printer's settings page, and saying so is the only way they will find it.
  if (!isStoreSlug(shop)) {
    return new Response("Unknown shop.", { status: 404 });
  }

  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await request.text());
  } catch {
    return nothingToPrint();
  }

  const key = form.get("ID") ?? "";
  const connection = form.get("ConnectionType");

  /* ------------------------------------------------- "anything for me?"
   *
   * Handled first and whole, because it is the only request that
   * repeats forever. Checking the key, noting the printer is alive and
   * finding the next ticket all happen in ONE database operation — see
   * pollForWork. Done as separate Prisma calls it was four, and four
   * round trips every 1.4 seconds is what exhausted the database's
   * monthly allowance and took the site down.
   */
  if (connection === "GetRequest") {
    const poll = await pollForWork(shop, key);
    if (!poll.authorised) {
      await notePrinterRejected(shop);
      return nothingToPrint();
    }
    return poll.job ? ticketResponse(printRequestInfo([poll.job.body])) : nothingToPrint();
  }

  /*
   * Everything else happens at most once per ticket printed, so it is
   * left as plain Prisma calls: clarity is worth more than an operation
   * nobody makes a thousand times an hour.
   */
  if (!(await printerBelongsTo(shop, key))) {
    /*
     * Answered as though idle, not as 401.
     *
     * A printer whose key is wrong — mistyped, or cleared by a factory
     * reset — would hammer an error response forever, and there is nobody
     * at a printer to read a status code. Silence is also the right answer
     * to somebody guessing keys: it tells them nothing about whether the
     * shop exists or whether a printer is configured.
     *
     * The manager's screen is where this becomes visible: a configured
     * printer that is never "last seen" is a printer whose key is wrong —
     * and since that reads identically to no printer at all, the refusal
     * is recorded so the manager's screen can say which it is.
     */
    await notePrinterRejected(shop);
    return nothingToPrint();
  }

  await touchPrinterSeen(shop);

  // ------------------------------------------------- "how did that go?"
  if (connection === "SetResponse") {
    const { ok, code } = readPrintResult(form.get("ResponseFile") ?? "");
    await recordPrintResult(shop, ok, code);
    return nothingToPrint();
  }

  // Status Notification and anything else Epson adds later. Being polled is
  // itself useful — it is what keeps "last seen" fresh above — so this is a
  // normal idle answer rather than a complaint.
  return nothingToPrint();
}
