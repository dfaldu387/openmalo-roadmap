import { describe, expect, it } from "vitest";
import { addDays, daysBetween } from "../src/rules.js";
import { businessDate, isDateString, weekStartMonday } from "../src/dates.js";

describe("isDateString", () => {
  it("accepts real calendar dates", () => {
    expect(isDateString("2026-12-14")).toBe(true);
    expect(isDateString("2028-02-29")).toBe(true);
  });

  it("rejects impossible dates and other formats", () => {
    expect(isDateString("2026-02-30")).toBe(false);
    expect(isDateString("2027-02-29")).toBe(false);
    expect(isDateString("14/12/2026")).toBe(false);
    expect(isDateString("2026-12-14T00:00:00Z")).toBe(false);
    expect(isDateString(null)).toBe(false);
  });
});

describe("daysBetween and addDays", () => {
  it("counts across month and year boundaries", () => {
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2026-12-14", "2026-12-14")).toBe(0);
    expect(daysBetween("2026-12-14", "2026-12-01")).toBe(-13);
  });

  it("handles leap days", () => {
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
  });

  it("adds days across a year end, and backwards", () => {
    expect(addDays("2026-12-25", 10)).toBe("2027-01-04");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
});

describe("weekStartMonday", () => {
  it("returns the Monday of the week, including for a Sunday", () => {
    // 2026-12-14 is a Monday; 2026-12-20 is the Sunday after it.
    expect(weekStartMonday("2026-12-14")).toBe("2026-12-14");
    expect(weekStartMonday("2026-12-17")).toBe("2026-12-14");
    expect(weekStartMonday("2026-12-20")).toBe("2026-12-14");
    expect(weekStartMonday("2026-12-13")).toBe("2026-12-07");
  });
});

describe("businessDate", () => {
  // 2026-12-13 19:30 UTC is already 2026-12-14 in India (UTC+5:30).
  const instant = "2026-12-13T19:30:00Z";

  it("uses the business time zone, not UTC", () => {
    expect(businessDate(instant, "Asia/Kolkata")).toBe("2026-12-14");
    expect(businessDate(instant, "UTC")).toBe("2026-12-13");
    expect(businessDate(instant, "America/New_York")).toBe("2026-12-13");
  });

  it("refuses a date-only string, which has no instant to convert", () => {
    expect(() => businessDate("2026-12-14", "Asia/Kolkata")).toThrow(/instant/);
  });
});
