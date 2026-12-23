/**
 * The piece of paper that comes out of the printer.
 *
 * ePOS-Print XML, which is the only language the TM-m30III speaks over
 * Server Direct Print. Built as a string rather than with an XML library
 * on purpose: the whole document is six kinds of element, every value that
 * goes into it is escaped by one function, and a dependency that renders
 * receipts is a dependency that can break receipts.
 *
 * **This is written for a cook, not for an accountant.** No prices, no tax,
 * no loyalty points — none of it tells anybody what to put in the fryer,
 * and every line that does not earn its place pushes the next order's
 * ticket further down a roll somebody has to tear off. What is here is what
 * the kitchen actually needs: which order, what to make, who it belongs to.
 *
 * The order number is printed twice the normal size at the top, because the
 * ticket's second job is to be stuck to the bag and read across a counter.
 */

/** 80 mm roll, font A. The m30III fits 48 characters across. */
export const TICKET_WIDTH = 48;

export type TicketLine = {
  quantity: number;
  name: string;
  /** "No onions", "Extra white sauce" — chosen at the menu. */
  options: string[];
  /** Typed by the customer against this one dish. */
  note: string | null;
};

export type Ticket = {
  orderNumber: string;
  /** Already formatted in the shop's own time — this module does no clocks. */
  placedAt: string;
  customerName: string;
  customerPhone: string;
  lines: TicketLine[];
  /** Typed by the customer against the whole order. */
  note: string | null;
  /**
   * A second copy, because the first one did not come out.
   *
   * Said on the paper rather than kept in the database, so the person
   * holding two identical tickets knows which situation they are in before
   * they cook the order twice.
   */
  reprint?: boolean;
};

/**
 * Everything a customer typed goes through here before it reaches the XML.
 *
 * A name with an ampersand in it, or a note containing a less-than sign,
 * would otherwise close the document early and the printer would reject
 * the whole ticket — the order silently never printing because somebody
 * wrote "Tom & Jerry". Control characters are dropped as well: the
 * printer reads some of them as commands, and a note is not allowed to
 * cut the paper.
 */
export function escapeXml(value: string): string {
  const printable = value.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "");
  return printable.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!,
  );
}

/**
 * One printed line.
 *
 * The trailing newline is explicit. ePOS `<text>` prints its content
 * exactly as given and does NOT end the line for you, so leaving it out
 * runs the whole ticket together into one paragraph — which is how the
 * first draft of this printed.
 */
function line(text = ""): string {
  return `<text>${escapeXml(text)}&#10;</text>`;
}

function rule(): string {
  return line("-".repeat(TICKET_WIDTH));
}

/**
 * Wrap to the paper rather than letting the printer decide.
 *
 * The printer's own wrap breaks mid-word and ignores our indentation, so a
 * long dish name with three options became an unreadable block. Words
 * longer than the line are hard-split, because a URL-ish string in a note
 * should not silently vanish off the edge.
 */
export function wrap(text: string, width: number, indent = ""): string[] {
  const room = Math.max(1, width - indent.length);
  const out: string[] = [];
  let current = "";

  for (const word of text.split(/\s+/).filter(Boolean)) {
    let piece = word;
    while (piece.length > room) {
      if (current) {
        out.push(indent + current);
        current = "";
      }
      out.push(indent + piece.slice(0, room));
      piece = piece.slice(room);
    }
    if (!current) current = piece;
    else if (current.length + 1 + piece.length <= room) current += ` ${piece}`;
    else {
      out.push(indent + current);
      current = piece;
    }
  }
  if (current) out.push(indent + current);
  return out.length > 0 ? out : [indent.trimEnd()];
}

/** Big and centred. */
const BIG = '<text align="center"/><text width="2" height="2"/><text em="true"/>';
/** Back to body text. */
const BODY =
  '<text align="left"/><text width="1" height="1"/><text em="false"/><text ul="false"/>';
/** A dish, which has to be readable from arm's length. */
const DISH = '<text width="1" height="2"/><text em="true"/>';

/**
 * Render one kitchen ticket.
 *
 * Returns the `<epos-print>` element only. Wrapping it for delivery is the
 * queue's job, because the same ticket is wrapped differently depending on
 * whether it is being handed to a printer or shown to a manager.
 */
export function ticketXml(ticket: Ticket): string {
  const parts: string[] = [
    '<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">',
    '<text lang="en"/><text smooth="true"/>',
  ];

  if (ticket.reprint) {
    parts.push('<text align="center"/><text width="1" height="1"/><text reverse="true"/>');
    parts.push(line(" REPRINT "));
    parts.push('<text reverse="false"/>');
  }

  parts.push(BIG, line(ticket.orderNumber), BODY);
  parts.push(line(ticket.placedAt));
  parts.push(rule());

  for (const item of ticket.lines) {
    parts.push(DISH);
    for (const text of wrap(`${item.quantity}x ${item.name}`, TICKET_WIDTH)) {
      parts.push(line(text));
    }
    parts.push(BODY);

    for (const option of item.options) {
      for (const text of wrap(option, TICKET_WIDTH, "   - ")) parts.push(line(text));
    }
    if (item.note) {
      for (const text of wrap(`** ${item.note}`, TICKET_WIDTH, "   ")) parts.push(line(text));
    }
  }

  parts.push(rule());

  if (ticket.note) {
    parts.push('<text em="true"/>');
    for (const text of wrap(`NOTE: ${ticket.note}`, TICKET_WIDTH)) parts.push(line(text));
    parts.push(BODY, rule());
  }

  // Last, because this is the half that gets read at the counter when the
  // food is called out, and the tear-off end is what faces the person.
  parts.push(DISH);
  for (const text of wrap(ticket.customerName, TICKET_WIDTH)) parts.push(line(text));
  parts.push(BODY, line(ticket.customerPhone));

  parts.push('<feed line="3"/>', '<cut type="feed"/>', "</epos-print>");
  return parts.join("");
}

/**
 * Wrap rendered tickets in the envelope Server Direct Print expects.
 *
 * `devid` of `local_printer` is the printer that asked — the m30III can
 * also drive other TM printers on the same network, which is the door left
 * open for a second printer at the counter without changing any of this.
 *
 * The timeout is the printer's own: how long it will keep trying before it
 * gives up and reports a failure back to us. Ten seconds is Epson's
 * example and is far longer than an 80 mm ticket takes.
 */
export function printRequestInfo(documents: string[]): string {
  const jobs = documents
    .map(
      (doc) =>
        `<ePOSPrint><Parameter><devid>local_printer</devid>` +
        `<timeout>10000</timeout></Parameter><PrintData>${doc}</PrintData></ePOSPrint>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="utf-8"?><PrintRequestInfo>${jobs}</PrintRequestInfo>`;
}

/**
 * Pull `success` and `code` out of the result the printer posted.
 *
 * Read with a regex rather than an XML parser on purpose. This is a fixed
 * one-element document from one firmware, the two attributes are
 * unambiguous in it, and the alternative is taking a parser dependency —
 * and running it over an unauthenticated request body — to learn one
 * boolean.
 *
 * Anything unparseable is read as a failure. A result we cannot understand
 * is not evidence that paper came out, and treating it as success would
 * mark a ticket printed that nobody ever saw.
 */
export function readPrintResult(responseFile: string): { ok: boolean; code: string } {
  const ok = /success="(true|false)"/i.exec(responseFile)?.[1]?.toLowerCase() === "true";
  const code = /code="([^"]*)"/i.exec(responseFile)?.[1] ?? "";
  return { ok, code: code || (ok ? "" : "Unknown") };
}

/**
 * What the printer's reply means in English.
 *
 * Only the ones a shop can actually do something about are named. Anything
 * else keeps its raw code, which is more use to whoever is reading the logs
 * than a guess would be.
 */
export function faultMessage(code: string): string {
  const known: Record<string, string> = {
    EPTR_REC_EMPTY: "Out of paper.",
    EPTR_COVER_OPEN: "The paper cover is open.",
    EPTR_CUTTER: "The cutter is jammed.",
    EPTR_MECHANICAL: "Mechanical error — switch it off and on.",
    EPTR_AUTOMATICAL: "The printer stopped to cool down.",
    EPTR_UNRECOVERABLE: "The printer needs attention.",
    EX_BADPORT: "The printer could not be reached.",
    EX_TIMEOUT: "The printer did not answer in time.",
    SchemaError: "The ticket was rejected as malformed.",
    DeviceNotFound: "No printer answered.",
  };
  return known[code] ?? `Printer reported ${code}.`;
}
