import { describe, expect, it } from "vitest";
import { dayWords, localDayWords, monthName, monthWords, timeRange } from "./when-words";

const TZ = "America/New_York";
const NOW = new Date("2026-10-30T16:00:00Z");

describe("when-words", () => {
  it("says a day with a comma, and the year only in another year", () => {
    expect(dayWords(new Date("2026-10-28T13:00:00Z"), TZ, NOW)).toBe("Wed, Oct 28");
    expect(dayWords(new Date("2027-01-02T15:00:00Z"), TZ, NOW)).toBe("Sat, Jan 2, 2027");
    // Late on Dec 31 in Miami is already Jan 1 in UTC: the day is Miami's.
    expect(dayWords(new Date("2027-01-01T03:00:00Z"), TZ, NOW)).toBe("Thu, Dec 31");
  });

  it("reads a calendar day without a zone shift", () => {
    expect(localDayWords("2026-10-31", NOW)).toBe("Sat, Oct 31");
    expect(localDayWords("2025-12-01", NOW)).toBe("Mon, Dec 1, 2025");
  });

  it("says a month, with and without its year", () => {
    expect(monthName("2026-10")).toBe("October");
    expect(monthWords("2026-10")).toBe("October 2026");
    expect(monthWords("2027-01")).toBe("January 2027");
  });

  it("says a range with full times, naming the end's day when it's another", () => {
    expect(timeRange(new Date("2026-10-28T13:00:00Z"), new Date("2026-10-28T21:00:00Z"), TZ)).toBe(
      "9:00 AM–5:00 PM"
    );
    expect(timeRange(new Date("2026-10-29T01:00:00Z"), new Date("2026-10-29T06:00:00Z"), TZ)).toBe(
      "9:00 PM–Thu 2:00 AM"
    );
  });
});
