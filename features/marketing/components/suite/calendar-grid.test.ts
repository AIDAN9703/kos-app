import { describe, expect, it } from "vitest";
import type { CalendarOffer, MarketingCalendar } from "@/features/marketing/marketing.types";
import { dayLabel, fullDayWords, monthWeeks, onDay } from "./calendar-grid";

const NOW = new Date("2026-12-23T17:00:00Z");

const offer = (
  code: string,
  from: string,
  to: string | null,
  status: CalendarOffer["status"] = "LIVE"
): CalendarOffer => ({ id: code, code, discount: "10% off", from, to, status });
const calendar = (c: Partial<MarketingCalendar> = {}): MarketingCalendar => ({
  month: "2026-12",
  campaigns: [],
  offers: [],
  ...c,
});

describe("monthWeeks", () => {
  const weeksOf = (c: Partial<MarketingCalendar> = {}) => monthWeeks(calendar(c));

  it("lays the month out Sunday first, its first and last week filled from the months around it", () => {
    const weeks = weeksOf();
    // December 2026 starts on a Tuesday and ends on a Thursday.
    expect(weeks).toHaveLength(5);
    expect(weeks[0].days.map((d) => [d.day, d.inMonth]).slice(0, 3)).toEqual([
      ["2026-11-29", false],
      ["2026-11-30", false],
      ["2026-12-01", true],
    ]);
    expect(weeks[4].days.map((d) => [d.day, d.inMonth]).slice(4)).toEqual([
      ["2026-12-31", true],
      ["2027-01-01", false],
      ["2027-01-02", false],
    ]);
    expect(weeks.flatMap((w) => w.days).filter((d) => d.inMonth)).toHaveLength(31);
  });

  it("has only the rows the month needs, across a clock change too", () => {
    expect(weeksOf({ month: "2026-02" })).toHaveLength(4);
    expect(weeksOf({ month: "2026-08" })).toHaveLength(6);
    const november = weeksOf({ month: "2026-11" }).flatMap((w) => w.days);
    expect(new Set(november.filter((d) => d.inMonth).map((d) => d.day)).size).toBe(30);
  });

  it("runs an offer's strip across every day it works, round only at its real ends", () => {
    const weeks = weeksOf({ offers: [offer("HOLIDAY", "2026-12-18", "2027-01-01")] });
    expect(weeks.map((w) => w.strips.length)).toEqual([0, 0, 1, 1, 1]);
    expect(weeks[2].strips[0]).toMatchObject({ column: 5, span: 2, starts: true, ends: false });
    expect(weeks[3].strips[0]).toMatchObject({ column: 0, span: 7, starts: false, ends: false });
    expect(weeks[4].strips[0]).toMatchObject({ column: 0, span: 6, starts: false, ends: true });
  });

  it("says an offer's discount once: where it starts, or in the first week shown", () => {
    const first = (c: Partial<MarketingCalendar>) =>
      weeksOf(c).map((w) => w.strips.filter((s) => s.first).map((s) => s.offer.code));
    const offers = [
      offer("HOLIDAY", "2026-12-17", null),
      offer("NEWYEAR", "2027-01-05", "2027-02-01"),
    ];
    expect(first({ offers })).toEqual([[], [], ["HOLIDAY"], [], []]);
    expect(first({ month: "2027-01", offers })).toEqual([["HOLIDAY"], ["NEWYEAR"], [], [], [], []]);
  });

  it("puts offers on the same days on lines of their own, and shares a line otherwise", () => {
    const weeks = weeksOf({
      offers: [
        offer("EARLY", "2026-12-06", "2026-12-07"),
        offer("BOTH", "2026-12-07", "2026-12-20"),
        offer("LATE", "2026-12-08", "2026-12-31"),
      ],
    });
    const lanes = (week: number) => weeks[week].strips.map((s) => [s.offer.code, s.lane]);
    expect(lanes(1)).toEqual([
      ["EARLY", 0],
      ["BOTH", 1],
      ["LATE", 0],
    ]);
    // Alone in the last week, it's on the first line.
    expect(lanes(4)).toEqual([["LATE", 0]]);
  });

  it("leaves no empty line over an offer that was on before the month's own", () => {
    const [week] = weeksOf({
      month: "2027-01",
      offers: [offer("HOLIDAY", "2026-12-17", null), offer("NEWYEAR", "2027-01-01", null)],
    });
    expect(week.strips.map((s) => [s.offer.code, s.lane])).toEqual([
      ["HOLIDAY", 0],
      ["NEWYEAR", 1],
    ]);
  });

  it("keeps room for a week's lines, and none where there are no offers", () => {
    const weeks = weeksOf({
      offers: [offer("ALL", "2026-12-15", null), offer("HOLIDAY", "2026-12-18", null)],
    });
    expect(weeks.map((w) => w.lanes)).toEqual([0, 0, 2, 2, 2]);
  });

  it("keeps the offers that start or end this month over ones that are always on, and counts the rest once", () => {
    const always = ["A", "B", "C", "D"].map((code) => offer(code, "2026-06-01", null));
    const weeks = weeksOf({ offers: [...always, offer("HOLIDAY", "2026-12-03", null)] });
    const codes = (week: number) => weeks[week].strips.map((s) => s.offer.code);
    expect(codes(0)).toEqual(["A", "B", "HOLIDAY"]);
    expect(weeks[0].days.map((d) => d.offersLeftOut)).toEqual([2, 0, 0, 0, 0, 0, 0]);
    expect(weeks.slice(1).some((w) => w.days.some((d) => d.offersLeftOut > 0))).toBe(false);
  });

  it("greys an offer that ended or was used up", () => {
    const live = (status: CalendarOffer["status"]) =>
      weeksOf({ offers: [offer("X", "2026-12-01", null, status)] })[0].strips[0].live;
    expect([live("LIVE"), live("COMING_UP"), live("ENDED"), live("USED_UP")]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe("a day", () => {
  const december = calendar({
    campaigns: [
      { id: "c1", label: "Holiday offer", status: "SCHEDULED", day: "2026-12-26", at: NOW },
      { id: "c2", label: "New boat", status: "DRAFT", day: "2026-12-27", at: null },
    ],
    offers: [offer("HOLIDAY", "2026-12-18", "2026-12-26"), offer("SPRING", "2026-12-27", null)],
  });

  it("holds its own campaigns, and the offers that work then, first and last day included", () => {
    const codes = (day: string) => onDay(december, day).offers.map((o) => o.code);
    expect(onDay(december, "2026-12-26").campaigns.map((c) => c.id)).toEqual(["c1"]);
    expect(codes("2026-12-26")).toEqual(["HOLIDAY"]);
    expect(codes("2026-12-27")).toEqual(["SPRING"]);
    expect(codes("2026-12-17")).toEqual([]);
  });

  it("is said whole to a screen reader", () => {
    expect(dayLabel(december, "2026-12-26", NOW)).toBe(
      "Sat, Dec 26: Holiday offer, scheduled; offer HOLIDAY"
    );
    expect(dayLabel(december, "2026-12-01", NOW)).toBe("Tue, Dec 1: nothing scheduled");
  });

  it("has its full date as a title, with the year only in another one", () => {
    expect(fullDayWords("2026-12-23", "2026-12-23")).toBe("Wednesday, December 23");
    expect(fullDayWords("2027-01-01", "2026-12-23")).toBe("Friday, January 1, 2027");
  });
});
