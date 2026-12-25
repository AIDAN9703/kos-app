import { describe, expect, it } from "vitest";
import {
  monthIsOver,
  STATEMENT_MONTHS_BACK,
  statementFileName,
  statementMonthOptions,
} from "./statement-months";

const NY = "America/New_York";

describe("statementMonthOptions", () => {
  it("offers each month that's over, newest first, back to the first charter", () => {
    const options = statementMonthOptions({
      now: new Date("2026-11-05T15:00:00Z"),
      timezones: [NY],
      earliest: new Date("2026-08-14T16:00:00Z"),
    });
    expect(options).toEqual([
      { value: "2026-10", label: "October 2026" },
      { value: "2026-09", label: "September 2026" },
      { value: "2026-08", label: "August 2026" },
    ]);
  });

  it("counts months on the owner's clock, across a year end", () => {
    // 03:00 UTC on Jan 1 is still Dec 31 in New York: December isn't over there.
    const options = statementMonthOptions({
      now: new Date("2027-01-01T03:00:00Z"),
      timezones: [NY],
      earliest: new Date("2026-10-31T23:30:00-04:00"),
    });
    expect(options.map((o) => o.value)).toEqual(["2026-11", "2026-10"]);
  });

  it("waits until the month is over where every one of their boats is", () => {
    // 6 PM on Oct 31 in Miami, already Nov 1 in Athens: October isn't over for both.
    const at = (timezones: string[]) =>
      statementMonthOptions({
        now: new Date("2026-10-31T22:00:00Z"),
        timezones,
        earliest: new Date("2026-09-14T16:00:00Z"),
      }).map((o) => o.value);
    expect(at(["Europe/Athens"])).toEqual(["2026-10", "2026-09"]);
    expect(at(["Europe/Athens", NY])).toEqual(["2026-09"]);
    expect(at([])).toEqual(["2026-09"]);
  });

  it("offers nothing before anything happened, or when the first charter is this month", () => {
    expect(statementMonthOptions({ now: new Date("2026-11-05T15:00:00Z"), timezones: [NY], earliest: null })).toEqual([]);
    expect(
      statementMonthOptions({
        now: new Date("2026-11-05T15:00:00Z"),
        timezones: [NY],
        earliest: new Date("2026-11-02T15:00:00Z"),
      })
    ).toEqual([]);
  });

  it("goes back two years at most", () => {
    const options = statementMonthOptions({
      now: new Date("2026-11-05T15:00:00Z"),
      timezones: [NY],
      earliest: new Date("2020-01-10T15:00:00Z"),
    });
    expect(options).toHaveLength(STATEMENT_MONTHS_BACK);
    expect(options.at(-1)?.value).toBe("2024-11");
  });
});

describe("monthIsOver", () => {
  it("waits until the month is over in every region", () => {
    const now = new Date("2026-11-01T02:00:00Z"); // Nov 1 in UTC, Oct 31 in Miami
    expect(monthIsOver("2026-10", now, ["UTC"])).toBe(true);
    expect(monthIsOver("2026-10", now, ["UTC", NY])).toBe(false);
    expect(monthIsOver("2026-10", new Date("2026-11-01T05:00:00Z"), [NY])).toBe(true);
    expect(monthIsOver("2026-11", new Date("2026-11-20T05:00:00Z"), [NY])).toBe(false);
    expect(monthIsOver("2026-10", now, [])).toBe(true);
  });
});

describe("the file", () => {
  it("names the month in the file name", () => {
    expect(statementFileName("2026-10")).toBe("kos-yachts-statement-2026-10.html");
  });
});
