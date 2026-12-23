import { describe, expect, it } from "vitest";
import type { CalendarOffer, MarketingCalendar } from "@/features/marketing/marketing.types";
import { dayLabel, monthGrid, onDay } from "./calendar-grid";

const NOW = new Date("2026-12-23T17:00:00Z");

const offer = (code: string, from: string, to: string | null): CalendarOffer => ({
  id: code,
  code,
  from,
  to,
  live: true,
});
const calendar = (c: Partial<MarketingCalendar> = {}): MarketingCalendar => ({
  month: "2026-12",
  campaigns: [],
  offers: [],
  unplanned: [],
  ...c,
});

describe("monthGrid", () => {
  it("lays the month out Sunday first, blank before the 1st and after the last day", () => {
    const { weeks } = monthGrid(calendar());
    // December 2026 starts on a Tuesday and ends on a Thursday.
    expect(weeks).toHaveLength(5);
    expect(weeks[0].days).toEqual([
      null,
      null,
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
    expect(weeks[4].days.slice(3)).toEqual(["2026-12-30", "2026-12-31", null, null]);
    expect(weeks.flatMap((w) => w.days).filter(Boolean)).toHaveLength(31);
  });

  it("has only the rows the month needs, across a clock change too", () => {
    expect(monthGrid(calendar({ month: "2026-02" })).weeks).toHaveLength(4);
    expect(monthGrid(calendar({ month: "2026-08" })).weeks).toHaveLength(6);
    const november = monthGrid(calendar({ month: "2026-11" })).weeks.flatMap((w) => w.days);
    expect(new Set(november.filter(Boolean)).size).toBe(30);
  });

  it("runs an offer's bar across its days, round only at its real ends", () => {
    const { weeks, lanes } = monthGrid(
      calendar({ offers: [offer("HOLIDAY", "2026-12-18", "2027-01-04")] })
    );
    expect(lanes).toBe(1);
    expect(weeks.map((w) => w.bars.length)).toEqual([0, 0, 1, 1, 1]);
    expect(weeks[2].bars[0]).toMatchObject({ column: 5, span: 2, starts: true, ends: false });
    expect(weeks[3].bars[0]).toMatchObject({ column: 0, span: 7, starts: false, ends: false });
    // Up to the month's last day, not past it.
    expect(weeks[4].bars[0]).toMatchObject({ column: 0, span: 5, ends: false });
  });

  it("puts offers on the same days on lines of their own, and shares a line otherwise", () => {
    const { weeks, lanes } = monthGrid(
      calendar({
        offers: [
          offer("EARLY", "2026-12-01", "2026-12-05"),
          offer("LATE", "2026-12-18", "2026-12-31"),
          offer("BOTH", "2026-12-04", "2026-12-20"),
        ],
      })
    );
    expect(lanes).toBe(2);
    const lane = (code: string) => weeks.flatMap((w) => w.bars).find((b) => b.code === code)?.lane;
    expect([lane("EARLY"), lane("LATE"), lane("BOTH")]).toEqual([0, 0, 1]);
  });

  it("draws the offers that start or end this month before ones that are always on, and counts the rest", () => {
    const always = ["A", "B", "C"].map((code) => offer(code, "2026-06-01", null));
    const { weeks, lanes, offersLeftOut } = monthGrid(
      calendar({ offers: [...always, offer("HOLIDAY", "2026-12-18", null)] })
    );
    expect(lanes).toBe(3);
    expect(offersLeftOut).toBe(1);
    expect(weeks.flatMap((w) => w.bars).some((b) => b.code === "HOLIDAY")).toBe(true);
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
    expect(dayLabel(december, "2026-12-01", NOW)).toBe("Tue, Dec 1: nothing on");
  });
});
