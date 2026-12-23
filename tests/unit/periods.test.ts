import { describe, expect, it } from "vitest";
import {
  daysBetween,
  eachDay,
  percentChange,
  previousPeriod,
  resolvePeriod,
  shiftDay,
} from "@/lib/admin/periods";

/**
 * The date filter decides every number on the dashboard, so it is worth
 * more care than it looks. Most of these are the cases that go wrong
 * quietly: a month boundary, a leap day, a window compared against a
 * window of a different length, and a percentage against zero.
 */

const TODAY = "2026-12-23";

describe("moving by whole days", () => {
  it("crosses a month end", () => {
    expect(shiftDay("2026-12-01", -1)).toBe("2026-11-30");
    expect(shiftDay("2026-11-30", 1)).toBe("2026-12-01");
  });

  it("crosses a year end", () => {
    expect(shiftDay("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("knows 2028 is a leap year", () => {
    expect(shiftDay("2028-02-28", 1)).toBe("2028-02-29");
    expect(shiftDay("2027-02-28", 1)).toBe("2027-03-01");
  });

  /*
   * Parsed as UTC on purpose. Parsed as local time, a shop in New York
   * would see "last 7 days" silently become six on the morning the clocks
   * go forward.
   */
  it("is not moved by the clocks changing", () => {
    expect(shiftDay("2027-03-14", 1)).toBe("2027-03-15");
    expect(shiftDay("2027-11-07", 1)).toBe("2027-11-08");
  });
});

describe("counting nights", () => {
  it("counts both ends", () => {
    expect(daysBetween("2026-12-23", "2026-12-23")).toBe(1);
    expect(daysBetween("2026-12-17", "2026-12-23")).toBe(7);
  });

  it("lists every night, so a quiet one is a zero rather than a gap", () => {
    expect(eachDay("2026-12-21", "2026-12-23")).toEqual([
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
    ]);
  });
});

describe("the preset windows", () => {
  it("today is one night", () => {
    expect(resolvePeriod("today", TODAY)).toMatchObject({ from: TODAY, to: TODAY });
  });

  it("yesterday is the night before, not today", () => {
    expect(resolvePeriod("yesterday", TODAY)).toMatchObject({
      from: "2026-12-22",
      to: "2026-12-22",
    });
  });

  it("last 7 days counts today as one of the seven", () => {
    const p = resolvePeriod("last7", TODAY);
    expect(p).toMatchObject({ from: "2026-12-17", to: TODAY });
    expect(daysBetween(p.from, p.to)).toBe(7);
  });

  it("last 30 days is thirty nights, not thirty-one", () => {
    const p = resolvePeriod("last30", TODAY);
    expect(daysBetween(p.from, p.to)).toBe(30);
  });

  it("takes a custom range", () => {
    expect(resolvePeriod("custom", TODAY, { from: "2026-12-01", to: "2026-12-10" })).toMatchObject(
      { from: "2026-12-01", to: "2026-12-10" },
    );
  });

  it("accepts a custom range entered back to front", () => {
    expect(resolvePeriod("custom", TODAY, { from: "2026-12-10", to: "2026-12-01" })).toMatchObject(
      { from: "2026-12-01", to: "2026-12-10" },
    );
  });

  /*
   * This page is reached by bookmarks and by links somebody has edited.
   * The right answer to a broken query string is the default view.
   */
  it("falls back to 30 days rather than breaking on nonsense", () => {
    for (const bad of [undefined, "", "last-century", "custom"]) {
      expect(resolvePeriod(bad, TODAY).key).toBe("last30");
    }
    expect(resolvePeriod("custom", TODAY, { from: "not-a-date", to: TODAY }).key).toBe("last30");
  });
});

describe("the window it is compared against", () => {
  it("is the same length, immediately before", () => {
    const now = resolvePeriod("last7", TODAY);
    const before = previousPeriod(now);
    expect(before).toMatchObject({ from: "2026-12-10", to: "2026-12-16" });
    expect(daysBetween(before.from, before.to)).toBe(7);
  });

  it("never overlaps the window it is compared against", () => {
    for (const key of ["today", "yesterday", "last7", "last30"]) {
      const now = resolvePeriod(key, TODAY);
      const before = previousPeriod(now);
      expect(before.to < now.from).toBe(true);
    }
  });

  it("compares one night against the night before", () => {
    const before = previousPeriod(resolvePeriod("today", TODAY));
    expect(before).toMatchObject({ from: "2026-12-22", to: "2026-12-22" });
  });
});

describe("the change arrow", () => {
  it("reads a rise and a fall", () => {
    expect(percentChange(120, 100)).toBeCloseTo(20);
    expect(percentChange(80, 100)).toBeCloseTo(-20);
  });

  /*
   * The case this whole function exists for. A first week has nothing
   * behind it, and every dashboard that prints "+∞%" or quietly rounds it
   * to "+100%" is lying exactly where the reader is least able to tell.
   */
  it("refuses to compare against nothing", () => {
    expect(percentChange(500, 0)).toBeNull();
    expect(percentChange(0, 0)).toBeNull();
  });

  it("reports a drop to zero as -100%, which is true", () => {
    expect(percentChange(0, 100)).toBeCloseTo(-100);
  });
});
