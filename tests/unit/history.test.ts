import { describe, expect, it } from "vitest";
import { csvField, csvRow, statusLabel, summarise } from "@/lib/admin/history";

describe("summarising an order in one line", () => {
  it("names the first dish and counts the rest", () => {
    expect(
      summarise([
        { nameSnapshot: "Chicken over Rice", quantity: 2 },
        { nameSnapshot: "Fries", quantity: 1 },
        { nameSnapshot: "Coke", quantity: 1 },
      ]),
    ).toBe("2× Chicken over Rice +2 more");
  });

  it("says nothing extra for a single dish", () => {
    expect(summarise([{ nameSnapshot: "Lamb Gyro", quantity: 1 }])).toBe("1× Lamb Gyro");
  });

  it("survives an order with no items rather than crashing the table", () => {
    expect(summarise([])).toBe("—");
  });
});

describe("the words the shop uses", () => {
  it("translates database states into English", () => {
    expect(statusLabel("PAID")).toBe("Waiting for the kitchen");
    expect(statusLabel("PICKED_UP")).toBe("Collected");
  });

  it("passes through anything it has not been taught", () => {
    expect(statusLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
  });
});

describe("the CSV", () => {
  it("quotes a field containing a comma, quote or newline", () => {
    expect(csvField("Chicken, extra hot")).toBe('"Chicken, extra hot"');
    expect(csvField('He said "no onions"')).toBe('"He said ""no onions"""');
    expect(csvField("line one\nline two")).toBe('"line one\nline two"');
  });

  it("leaves an ordinary field alone", () => {
    expect(csvField("SH-1042")).toBe("SH-1042");
    expect(csvField(12.5)).toBe("12.5");
  });

  /*
   * The one that matters. This file is opened in Excel every time, and a
   * customer who writes their name as "+Ali" or a note beginning "=" is
   * otherwise handed to the spreadsheet as a formula to execute.
   */
  it("defuses a field a spreadsheet would run as a formula", () => {
    for (const hostile of ["=1+1", "+Ali", "-2", "@SUM(A1)"]) {
      expect(csvField(hostile).startsWith("'")).toBe(true);
    }
  });

  it("defuses and quotes together when both apply", () => {
    expect(csvField('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
  });

  it("joins a row with commas", () => {
    expect(csvRow(["SH-1", "New Brunswick", 13.85])).toBe("SH-1,New Brunswick,13.85");
  });
});
