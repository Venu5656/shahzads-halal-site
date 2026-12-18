import { describe, expect, it } from "vitest";
import { nyParts, serviceDayDate, serviceDayOf } from "@/lib/hours";

/**
 * The trading day is the single most dangerous piece of arithmetic here.
 *
 * Loyalty, every sales figure and the staff screen all have to agree on which
 * day an order belongs to. If they disagree, one night's takings split across
 * two rows and the busiest part of the night reads as two quiet mornings — and
 * it would look like a loyalty bug rather than a reporting one.
 *
 * Times below are UTC. New York runs UTC−5 in winter and UTC−4 in summer, so
 * the DST cases are the point, not an afterthought.
 */

describe("serviceDayOf", () => {
  it("counts an evening order on the day it was placed", () => {
    // Saturday 12 Dec 2026, 8 PM New York = 01:00 UTC on the Sunday.
    expect(serviceDayOf(new Date("2026-12-13T01:00:00Z"))).toBe("2026-12-12");
  });

  it("counts a 1:30 AM order as the night before", () => {
    // Sunday 13 Dec, 01:30 New York. The kitchen is still on Saturday's shift.
    expect(serviceDayOf(new Date("2026-12-13T06:30:00Z"))).toBe("2026-12-12");
  });

  it("rolls over at 3 AM, not at midnight", () => {
    // 02:59 New York is still the previous night.
    expect(serviceDayOf(new Date("2026-12-13T07:59:00Z"))).toBe("2026-12-12");
    // 03:00 New York starts the new one.
    expect(serviceDayOf(new Date("2026-12-13T08:00:00Z"))).toBe("2026-12-13");
  });

  it("steps back across a month boundary", () => {
    // 1 Jan 2027, 01:00 New York belongs to New Year's Eve.
    expect(serviceDayOf(new Date("2027-01-01T06:00:00Z"))).toBe("2026-12-31");
  });

  it("steps back across a leap day", () => {
    // 1 Mar 2028, 02:00 New York. 2028 is a leap year, so the night before is
    // the 29th of February and not the 28th.
    expect(serviceDayOf(new Date("2028-03-01T07:00:00Z"))).toBe("2028-02-29");
  });

  it("holds up in summer, when New York is an hour further from UTC", () => {
    // 01:30 New York on 11 Jul 2026 is 05:30 UTC, not 06:30.
    expect(serviceDayOf(new Date("2026-07-11T05:30:00Z"))).toBe("2026-07-10");
    expect(serviceDayOf(new Date("2026-07-11T07:30:00Z"))).toBe("2026-07-11");
  });

  it("does not shift when the server is in another timezone", () => {
    // The same instant must give the same trading day whatever TZ the process
    // thinks it is in — this is why nyParts goes through Intl rather than
    // reading the local clock.
    const instant = new Date("2026-12-13T06:30:00Z");
    const before = process.env.TZ;
    try {
      process.env.TZ = "Asia/Kolkata";
      expect(serviceDayOf(instant)).toBe("2026-12-12");
      process.env.TZ = "UTC";
      expect(serviceDayOf(instant)).toBe("2026-12-12");
    } finally {
      process.env.TZ = before;
    }
  });

  it("puts a Sunday-morning tail on Saturday, despite Sunday opening later", () => {
    // Sunday opens at noon; Saturday closes at 3 AM. 01:00 on Sunday 13 Dec is
    // Saturday's trade, and must not be dragged forward onto a day the shop had
    // not opened yet — which would file it under a day with no shift at all.
    expect(serviceDayOf(new Date("2026-12-13T06:00:00Z"))).toBe("2026-12-12");
  });
});

describe("serviceDayDate", () => {
  it("lands on UTC midnight so a date-only column cannot drift", () => {
    const d = serviceDayDate(new Date("2026-12-13T06:30:00Z"));
    expect(d.toISOString()).toBe("2026-12-12T00:00:00.000Z");
    expect(d.getUTCHours()).toBe(0);
  });

  it("agrees with serviceDayOf for the same instant", () => {
    for (const iso of [
      "2026-12-13T01:00:00Z",
      "2026-12-13T06:30:00Z",
      "2027-01-01T06:00:00Z",
      "2026-07-11T05:30:00Z",
    ]) {
      const instant = new Date(iso);
      expect(serviceDayDate(instant).toISOString().slice(0, 10)).toBe(serviceDayOf(instant));
    }
  });
});

describe("nyParts", () => {
  it("reports the New York wall clock, not the server's", () => {
    const p = nyParts(new Date("2026-12-13T06:30:00Z"));
    expect(p).toMatchObject({ year: 2026, month: 12, day: 13, h: 1, m: 30 });
    expect(p.weekday).toBe(0); // Sunday — 13 Dec 2026
  });

  it("renders midnight as hour 0", () => {
    const p = nyParts(new Date("2026-12-13T05:00:00Z"));
    expect(p.h).toBe(0);
    expect(p.day).toBe(13);
  });
});
