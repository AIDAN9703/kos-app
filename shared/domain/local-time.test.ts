import { describe, expect, it } from "vitest";
import {
  addDays,
  atLocalMinutes,
  diffDays,
  isMonth,
  localDate,
  localMonth,
  middayUtc,
  minutesAfterLocalMidnight,
  monthDays,
  monthOf,
  monthsEndingWith,
  shiftMonth,
  startOfLocalDay,
} from "./local-time";

const NY = "America/New_York";
const CHI = "America/Chicago";
const ATH = "Europe/Athens";

describe("localDate", () => {
  it("is the date on the region's wall clock, not in UTC", () => {
    // 03:30 UTC on the 15th is still the evening of the 14th in New York.
    expect(localDate(new Date("2026-07-15T03:30:00Z"), NY)).toBe("2026-07-14");
    expect(localDate(new Date("2026-07-15T03:30:00Z"), ATH)).toBe("2026-07-15");
  });

  it("follows the DST changes", () => {
    // New York leaves DST at 06:00 UTC on 2026-11-01 (02:00 EDT → 01:00 EST).
    expect(localDate(new Date("2026-11-01T03:59:00Z"), NY)).toBe("2026-10-31");
    expect(localDate(new Date("2026-11-01T04:00:00Z"), NY)).toBe("2026-11-01");
    expect(localDate(new Date("2026-11-02T04:59:00Z"), NY)).toBe("2026-11-01");
    expect(localDate(new Date("2026-11-02T05:00:00Z"), NY)).toBe("2026-11-02");
  });

  it("refuses an invalid time or an unknown zone", () => {
    expect(() => localDate(new Date("nope"), NY)).toThrow(RangeError);
    expect(() => localDate(new Date(), "Mars/Olympus")).toThrow("Unknown time zone");
    expect(() => localDate(new Date(), "")).toThrow("Unknown time zone: (empty)");
  });
});

describe("addDays and diffDays", () => {
  it("are calendar arithmetic, unaffected by DST", () => {
    expect(addDays("2026-03-15", -7)).toBe("2026-03-08");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-05-01", 0)).toBe("2026-05-01");
    expect(diffDays("2026-03-15", "2026-03-08")).toBe(7);
    expect(diffDays("2026-03-08", "2026-03-15")).toBe(-7);
    expect(diffDays("2026-11-08", "2026-10-25")).toBe(14);
  });

  it("refuse anything that isn't a real date or a whole number of days", () => {
    expect(() => addDays("2026-02-30", 1)).toThrow("Not a date");
    expect(() => addDays("2026-2-3", 1)).toThrow("Not a date");
    expect(() => addDays("tomorrow", 1)).toThrow("Not a date");
    expect(() => addDays("2026-02-03", 1.5)).toThrow("whole number");
    expect(() => diffDays("2026-13-01", "2026-01-01")).toThrow("Not a date");
  });
});

describe("shiftMonth", () => {
  it("steps months across a year", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-10", 0)).toBe("2026-10");
  });
});

describe("months", () => {
  it("reads a date's month", () => {
    expect(monthOf("2026-10-31")).toBe("2026-10");
    expect(monthOf("2026-11-01")).toBe("2026-11");
  });

  it("reads a moment's month in its own zone", () => {
    const at = new Date("2026-10-31T23:30:00Z");
    expect(localMonth(at, NY)).toBe("2026-10");
    expect(localMonth(at, ATH)).toBe("2026-11");
  });

  it("lists the months ending with one, across a year", () => {
    expect(monthsEndingWith("2026-02", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monthsEndingWith("2026-02", 1)).toEqual(["2026-02"]);
  });

  it("gives a month's first day and the next month's", () => {
    expect(monthDays("2026-11")).toEqual({ first: "2026-11-01", next: "2026-12-01" });
    expect(monthDays("2026-12")).toEqual({ first: "2026-12-01", next: "2027-01-01" });
    expect(monthDays("2026-01")).toEqual({ first: "2026-01-01", next: "2026-02-01" });
  });

  it("starts a month at local midnight", () => {
    expect(startOfLocalDay(monthDays("2026-03").first, NY).toISOString()).toBe(
      "2026-03-01T05:00:00.000Z"
    );
    expect(startOfLocalDay(monthDays("2026-07").first, NY).toISOString()).toBe(
      "2026-07-01T04:00:00.000Z"
    );
  });

  it("knows a month from anything else", () => {
    expect(isMonth("2026-10")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-00")).toBe(false);
    expect(isMonth("October")).toBe(false);
    expect(isMonth(["2026-10"])).toBe(false);
    expect(isMonth(undefined)).toBe(false);
  });

  it("keeps a picked day at midday UTC", () => {
    expect(middayUtc("2026-11-08").toISOString()).toBe("2026-11-08T12:00:00.000Z");
    expect(Number.isNaN(middayUtc("soon").getTime())).toBe(true);
  });
});

describe("startOfLocalDay and atLocalMinutes", () => {
  it("start the day at local midnight, also on a DST day", () => {
    expect(startOfLocalDay("2026-07-15", NY).toISOString()).toBe("2026-07-15T04:00:00.000Z");
    expect(startOfLocalDay("2026-01-15", NY).toISOString()).toBe("2026-01-15T05:00:00.000Z");
    // 2026-03-08 begins in EST and ends in EDT: a 23-hour day.
    const start = startOfLocalDay("2026-03-08", NY).getTime();
    const next = startOfLocalDay("2026-03-09", NY).getTime();
    expect((next - start) / 3_600_000).toBe(23);
  });

  it("place wall-clock minutes on the date", () => {
    expect(atLocalMinutes("2026-07-15", 9 * 60, NY).toISOString()).toBe("2026-07-15T13:00:00.000Z");
    expect(atLocalMinutes("2026-07-15", 9 * 60 + 45, CHI).toISOString()).toBe(
      "2026-07-15T14:45:00.000Z"
    );
    expect(atLocalMinutes("2026-07-15", 10 * 60, ATH).toISOString()).toBe(
      "2026-07-15T07:00:00.000Z"
    );
  });

  it("roll 1440 and more into the next days, and negatives back", () => {
    expect(atLocalMinutes("2026-07-15", 1440, NY).toISOString()).toBe("2026-07-16T04:00:00.000Z");
    expect(atLocalMinutes("2026-07-15", 1440 + 90, NY).toISOString()).toBe(
      "2026-07-16T05:30:00.000Z"
    );
    expect(atLocalMinutes("2026-07-15", -60, NY).toISOString()).toBe("2026-07-15T03:00:00.000Z");
  });

  it("refuse fractional minutes and unknown zones", () => {
    expect(() => atLocalMinutes("2026-07-15", 9.5, NY)).toThrow("whole number");
    expect(() => atLocalMinutes("2026-07-15", 0, "Nowhere/Land")).toThrow("Unknown time zone");
  });
});

describe("minutesAfterLocalMidnight", () => {
  it("reads the wall clock in the zone", () => {
    expect(minutesAfterLocalMidnight(new Date("2026-07-15T13:00:00Z"), NY)).toBe(540);
    expect(minutesAfterLocalMidnight(new Date("2026-07-15T04:00:00Z"), NY)).toBe(0);
    expect(minutesAfterLocalMidnight(new Date("2026-07-16T03:59:59Z"), NY)).toBe(1439);
    expect(minutesAfterLocalMidnight(new Date("2026-07-15T07:00:00Z"), ATH)).toBe(600);
  });

  it("is wall-clock time on a DST day, not time elapsed", () => {
    // 10:00 EDT on the day the clocks go forward: 9 hours after midnight, but it reads 10:00.
    expect(minutesAfterLocalMidnight(new Date("2026-03-08T14:00:00Z"), NY)).toBe(600);
  });

  it("refuses an invalid time", () => {
    expect(() => minutesAfterLocalMidnight(new Date(Number.NaN), NY)).toThrow(RangeError);
  });
});
