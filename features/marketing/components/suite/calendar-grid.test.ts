import { describe, expect, it } from "vitest";
import type { CalendarOffer, MarketingCalendar } from "@/features/marketing/marketing.types";
import {
  dayLabel,
  fullDayWords,
  markWords,
  monthWeeks,
  offersInMonth,
  offersOn,
} from "./calendar-grid";

const NOW = new Date("2026-12-23T17:00:00Z");
const TODAY = "2026-12-23";

const offer = (
  code: string,
  from: string,
  to: string | null,
  status: CalendarOffer["status"] = "LIVE"
): CalendarOffer => ({ id: code, code, discount: "10% off", from, to, status });
const calendar = (c: Partial<MarketingCalendar> = {}): MarketingCalendar => ({
  month: "2026-12",
  campaigns: [],
  posts: [],
  offers: [],
  ...c,
});

describe("monthWeeks", () => {
  const weeksOf = (c: Partial<MarketingCalendar> = {}) => monthWeeks(calendar(c));

  it("lays the month out Sunday first, its first and last week filled from the months around it", () => {
    const weeks = weeksOf();
    // December 2026 starts on a Tuesday and ends on a Thursday.
    expect(weeks).toHaveLength(5);
    expect(weeks[0].map((d) => [d.day, d.inMonth]).slice(0, 3)).toEqual([
      ["2026-11-29", false],
      ["2026-11-30", false],
      ["2026-12-01", true],
    ]);
    expect(weeks[4].map((d) => [d.day, d.inMonth]).slice(4)).toEqual([
      ["2026-12-31", true],
      ["2027-01-01", false],
      ["2027-01-02", false],
    ]);
    expect(weeks.flat().filter((d) => d.inMonth)).toHaveLength(31);
  });

  it("has only the rows the month needs, across a clock change too", () => {
    expect(weeksOf({ month: "2026-02" })).toHaveLength(4);
    expect(weeksOf({ month: "2026-08" })).toHaveLength(6);
    const november = weeksOf({ month: "2026-11" }).flat();
    expect(new Set(november.filter((d) => d.inMonth).map((d) => d.day)).size).toBe(30);
  });

  it("marks the day an offer starts and its last, and none of the days between", () => {
    const offers = [
      offer("HOLIDAY", "2026-12-18", "2027-01-01"),
      offer("FLASH", "2026-12-18", "2026-12-18"),
      offer("ALWAYS", "2026-06-01", null),
    ];
    const marked = weeksOf({ offers })
      .flat()
      .filter((d) => d.marks.length > 0)
      .map((d) => [d.day, d.marks.map(markWords)]);
    expect(marked).toEqual([
      ["2026-12-18", ["HOLIDAY starts", "FLASH 1 day only"]],
      ["2027-01-01", ["HOLIDAY ends"]],
    ]);
  });
});

describe("the month's offers", () => {
  it("are the ones that run in it, first and last day included, not in the days around it", () => {
    const offers = [
      offer("ENDED", "2026-11-01", "2026-11-30"),
      offer("FIRST", "2026-11-01", "2026-12-01"),
      offer("ALWAYS", "2026-06-01", null),
      offer("LAST", "2026-12-31", null),
      offer("NEXT", "2027-01-01", null),
    ];
    expect(offersInMonth(calendar({ offers })).map((o) => o.code)).toEqual([
      "FIRST",
      "ALWAYS",
      "LAST",
    ]);
  });
});

describe("a day", () => {
  const december = calendar({
    campaigns: [
      {
        id: "c1",
        label: "Holiday offer",
        status: "SCHEDULED",
        day: "2026-12-26",
        at: new Date("2026-12-26T15:00:00Z"),
        notSent: false,
      },
    ],
    offers: [offer("HOLIDAY", "2026-12-18", "2026-12-26"), offer("SPRING", "2026-12-27", null)],
  });

  it("has the offers that work then, first and last day included", () => {
    const codes = (day: string) => offersOn(december, day).map((o) => o.code);
    expect(codes("2026-12-26")).toEqual(["HOLIDAY"]);
    expect(codes("2026-12-27")).toEqual(["SPRING"]);
    expect(codes("2026-12-17")).toEqual([]);
  });

  it("is said whole to a screen reader", () => {
    const days = monthWeeks(december).flat();
    const said = (day: string) =>
      dayLabel(days.find((d) => d.day === day)!, { now: NOW, today: TODAY });
    expect(said("2026-12-26")).toBe(
      "Sat, Dec 26: Holiday offer, scheduled, 10:00 AM; HOLIDAY ends"
    );
    expect(said("2026-12-22")).toBe("Tue, Dec 22: nothing scheduled");
  });

  it("has its full date as a title, with the year only in another one", () => {
    expect(fullDayWords("2026-12-23", TODAY)).toBe("Wednesday, December 23");
    expect(fullDayWords("2027-01-01", TODAY)).toBe("Friday, January 1, 2027");
  });
});
