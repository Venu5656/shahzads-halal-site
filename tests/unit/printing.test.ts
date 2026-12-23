import { describe, expect, it } from "vitest";
import {
  escapeXml,
  faultMessage,
  printRequestInfo,
  readPrintResult,
  ticketXml,
  TICKET_WIDTH,
  wrap,
  type Ticket,
} from "@/lib/printing/epos";

/**
 * The ticket is the one thing in this system nobody can fix at the time.
 *
 * Every other failure has a human in front of a screen who can see
 * something is wrong. A malformed ticket is rejected by a printer standing
 * on a counter with nobody watching it, at one in the morning, and the
 * only symptom is paper that does not come out — which looks exactly like
 * a quiet night.
 *
 * So the XML is checked here rather than discovered there.
 */

const base: Ticket = {
  orderNumber: "SH-4821",
  placedAt: "Fri, 11:42 PM",
  customerName: "Imran",
  customerPhone: "(732) 555-0123",
  lines: [
    { quantity: 2, name: "Chicken over Rice", options: ["White sauce", "No onions"], note: null },
    { quantity: 1, name: "Lamb Gyro", options: [], note: "extra hot" },
  ],
  note: null,
};

describe("escaping what a customer typed", () => {
  it("escapes the five characters that would break the document", () => {
    expect(escapeXml(`& < > " '`)).toBe("&amp; &lt; &gt; &quot; &apos;");
  });

  it("cannot be used to close the document early", () => {
    const hostile = "</epos-print><cut/>";
    expect(escapeXml(hostile)).not.toContain("<");
    expect(escapeXml(hostile)).not.toContain(">");
  });

  /*
   * The printer reads some control bytes as commands. A note is allowed to
   * say anything; it is not allowed to cut the paper.
   */
  it("drops control characters but keeps ordinary text", () => {
    expect(escapeXml("a\u001Bb\u0000c")).toBe("abc");
    expect(escapeXml("Ordinary note.")).toBe("Ordinary note.");
  });

  it("survives a name with an ampersand, which is what broke the first draft", () => {
    const mail = ticketXml({ ...base, customerName: "Tom & Jerry" });
    expect(mail).toContain("Tom &amp; Jerry");
    expect(mail).not.toContain("Tom & Jerry");
  });
});

describe("wrapping to the paper", () => {
  it("never exceeds the roll width", () => {
    const long = "Chicken over rice with extra white sauce and no onions whatsoever please";
    for (const line of wrap(long, TICKET_WIDTH)) {
      expect(line.length).toBeLessThanOrEqual(TICKET_WIDTH);
    }
  });

  it("keeps the indent on every line, not just the first", () => {
    const lines = wrap("one two three four five six seven eight nine ten", 20, "   - ");
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line.startsWith("   - ")).toBe(true);
  });

  it("hard-splits a word longer than the paper rather than losing it", () => {
    const lines = wrap("a".repeat(70), TICKET_WIDTH);
    expect(lines.join("").replace(/\s/g, "")).toBe("a".repeat(70));
  });

  it("gives back one empty line for empty text, never nothing", () => {
    expect(wrap("", TICKET_WIDTH)).toHaveLength(1);
  });
});

describe("the kitchen ticket", () => {
  const xml = ticketXml(base);

  it("is a complete ePOS document in the namespace the printer expects", () => {
    expect(xml.startsWith("<epos-print ")).toBe(true);
    expect(xml).toContain('xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print"');
    expect(xml.endsWith("</epos-print>")).toBe(true);
  });

  it("has balanced angle brackets", () => {
    expect(xml.split("<").length).toBe(xml.split(">").length);
  });

  it("names the order, the dishes, their options and the customer", () => {
    expect(xml).toContain("SH-4821");
    expect(xml).toContain("2x Chicken over Rice");
    expect(xml).toContain("White sauce");
    expect(xml).toContain("No onions");
    expect(xml).toContain("1x Lamb Gyro");
    expect(xml).toContain("Imran");
    expect(xml).toContain("(732) 555-0123");
  });

  it("carries a note written against one dish", () => {
    expect(xml).toContain("extra hot");
  });

  it("carries a note written against the whole order", () => {
    expect(ticketXml({ ...base, note: "Ring when outside" })).toContain("Ring when outside");
  });

  /*
   * This is for whoever is cooking. Money belongs on the customer's
   * receipt and on the manager's dashboard, and every line that is not
   * an instruction pushes the next order further down the roll.
   */
  it("prints no prices", () => {
    expect(xml).not.toContain("$");
  });

  it("cuts the paper, or the next ticket prints onto this one", () => {
    expect(xml).toContain("<cut ");
  });

  it("ends every line, because ePOS text does not break lines by itself", () => {
    // Each <text> that carries content ends with an explicit newline.
    const withContent = xml.match(/<text>[^<]+<\/text>/g) ?? [];
    expect(withContent.length).toBeGreaterThan(5);
    for (const t of withContent) expect(t.endsWith("&#10;</text>")).toBe(true);
  });

  it("says so on the paper when it is a second copy", () => {
    expect(ticketXml({ ...base, reprint: true })).toContain("REPRINT");
    expect(xml).not.toContain("REPRINT");
  });

  it("still prints an order with no options and no notes", () => {
    const bare = ticketXml({
      ...base,
      lines: [{ quantity: 1, name: "Fries", options: [], note: null }],
    });
    expect(bare).toContain("1x Fries");
    expect(bare).toContain("<cut ");
  });
});

describe("the envelope the printer collects", () => {
  it("wraps each document with a device and a timeout", () => {
    const body = printRequestInfo([ticketXml(base)]);
    expect(body.startsWith('<?xml version="1.0" encoding="utf-8"?><PrintRequestInfo>')).toBe(true);
    expect(body).toContain("<devid>local_printer</devid>");
    expect(body).toContain("<timeout>10000</timeout>");
    expect(body.endsWith("</PrintRequestInfo>")).toBe(true);
  });
});

describe("reading what the printer said back", () => {
  const success =
    '<?xml version="1.0" encoding="utf-8"?><PrintResponseInfo Version="1.00">' +
    '<response xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print" ' +
    'success="true" code="" status="251854870" battery="0"/></PrintResponseInfo>';

  const outOfPaper =
    '<PrintResponseInfo Version="1.00"><response success="false" ' +
    'code="EPTR_REC_EMPTY" status="1" battery="0"/></PrintResponseInfo>';

  it("reads a success", () => {
    expect(readPrintResult(success)).toEqual({ ok: true, code: "" });
  });

  it("reads a failure and keeps the printer's own code", () => {
    expect(readPrintResult(outOfPaper)).toEqual({ ok: false, code: "EPTR_REC_EMPTY" });
  });

  /*
   * The decisive one. Anything we cannot read is NOT evidence that paper
   * came out, and reading it as success would mark a ticket printed that
   * nobody ever saw — the exact silent loss this whole design avoids.
   */
  it("treats anything it cannot understand as a failure", () => {
    for (const junk of ["", "<html>504 Gateway Timeout</html>", "success=true", "{}"]) {
      expect(readPrintResult(junk).ok).toBe(false);
    }
  });
});

describe("telling the shop what to do about it", () => {
  it("turns the common faults into something a cook can act on", () => {
    expect(faultMessage("EPTR_REC_EMPTY")).toMatch(/paper/i);
    expect(faultMessage("EPTR_COVER_OPEN")).toMatch(/cover/i);
  });

  it("keeps an unknown code rather than inventing a meaning for it", () => {
    expect(faultMessage("EPTR_SOMETHING_NEW")).toContain("EPTR_SOMETHING_NEW");
  });
});
