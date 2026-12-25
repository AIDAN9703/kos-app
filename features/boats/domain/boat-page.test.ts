import { describe, expect, it } from "vitest";
import type { GridItem } from "@/features/availability/domain/fleet-calendar";
import { gridDays } from "@/features/availability/domain/fleet-calendar";
import { boatMonthWeeks, formatBlockRange } from "./boat-month";
import {
  boatCalendarHref,
  boatPageMonth,
  clockLabel,
  goLiveSteps,
  hoursLabel,
  insuranceState,
  minutesText,
  monthParam,
} from "./boat-page";
import { fillNets, rateViews, ratesToSave, type SavedRate } from "./rate-rows";

const NY = "America/New_York";
const DAY = 86_400_000;

describe("boatPageMonth (?month=)", () => {
  const today = "2026-11-05";

  it("reads a month as its first day", () => {
    expect(boatPageMonth("2026-12", today)).toBe("2026-12-01");
    expect(boatPageMonth(["2027-01", "2027-02"], today)).toBe("2027-01-01");
    expect(monthParam("2027-01-01")).toBe("2027-01");
    expect(boatCalendarHref("b1", "2026-12-24")).toBe("/admin/boats/b1?month=2026-12#calendar");
  });

  it("falls back to this month for anything else", () => {
    for (const raw of [
      undefined,
      "",
      "2026-13",
      "2026-00",
      "2026-1",
      "nov",
      "2026-11-05",
      202611,
      "2040-01",
    ]) {
      expect(boatPageMonth(raw, today)).toBe("2026-11-01");
    }
  });
});

describe("goLiveSteps (To go live)", () => {
  const now = new Date("2026-11-05T12:00:00Z");
  const ready = {
    photoCount: 5,
    ownerIsHouse: false,
    rates: [{ isActive: true, ownerNetCents: 130_000 }],
    regionId: "miami",
    locationLabel: "Miami Beach Marina",
    insuranceExpiry: new Date("2027-06-01T00:00:00Z"),
  };

  it("is all done for a ready boat", () => {
    expect(goLiveSteps(ready, now).every((s) => s.done)).toBe(true);
  });

  it("names what's missing", () => {
    const steps = goLiveSteps(
      {
        photoCount: 2,
        ownerIsHouse: false,
        rates: [{ isActive: true, ownerNetCents: null }],
        regionId: null,
        locationLabel: " ",
        insuranceExpiry: new Date("2026-11-01T00:00:00Z"),
      },
      now
    );
    expect(steps.filter((s) => !s.done).map((s) => s.step)).toEqual([
      "photos",
      "rate",
      "region",
      "location",
      "insurance",
    ]);
    expect(steps[0].label).toBe("At least 5 photos (2 now)");
  });

  it("needs a bookable rate, and a net only on an owner's boat", () => {
    const off = goLiveSteps({ ...ready, rates: [{ isActive: false, ownerNetCents: 100 }] }, now);
    expect(off.find((s) => s.step === "rate")?.done).toBe(false);
    const fleet = goLiveSteps(
      { ...ready, ownerIsHouse: true, rates: [{ isActive: true, ownerNetCents: null }] },
      now
    );
    expect(fleet.find((s) => s.step === "rate")).toMatchObject({
      done: true,
      label: "A rate guests can book",
    });
  });

  it("counts a net the viewer can't see", () => {
    const hidden = goLiveSteps(
      { ...ready, rates: [{ isActive: true, ownerNetCents: null, hasOwnerNet: true }] },
      now
    );
    expect(hidden.find((s) => s.step === "rate")?.done).toBe(true);
    const none = goLiveSteps(
      { ...ready, rates: [{ isActive: true, ownerNetCents: null, hasOwnerNet: false }] },
      now
    );
    expect(none.find((s) => s.step === "rate")?.done).toBe(false);
  });
});

describe("insuranceState", () => {
  const now = new Date("2026-11-05T12:00:00Z");
  it("is amber within 45 days and red once it ends", () => {
    expect(insuranceState(null, now)).toBe("none");
    expect(insuranceState(new Date(now.getTime() + 46 * DAY), now)).toBe("ok");
    expect(insuranceState(new Date(now.getTime() + 45 * DAY), now)).toBe("soon");
    expect(insuranceState(new Date(now.getTime() + 1000), now)).toBe("soon");
    expect(insuranceState(now, now)).toBe("ended");
  });
});

describe("boatMonthWeeks", () => {
  const days = gridDays("2026-11-01", "month");
  const item = (g: Partial<GridItem>): GridItem => ({
    id: "i1",
    boatId: "b1",
    kind: "trip",
    startsAt: new Date("2026-11-07T15:00:00Z"),
    endsAt: new Date("2026-11-07T19:00:00Z"),
    tripId: "t1",
    tripRef: "KOS-1042",
    guestName: "Maria Alvarez",
    busyKind: null,
    note: null,
    clash: false,
    ...g,
  });

  it("lays November 2026 out Sunday first", () => {
    const weeks = boatMonthWeeks(days, [], NY, "2026-11-05");
    expect(weeks).toHaveLength(5);
    expect(weeks[0][0]?.date).toBe("2026-11-01");
    expect(weeks[4][1]?.date).toBe("2026-11-30");
    expect(weeks[4].slice(2).every((c) => c === null)).toBe(true);
    expect(weeks[0][4]).toMatchObject({ day: 5, today: true, past: false });
    expect(weeks[0][3]).toMatchObject({ past: true, top: null, label: "" });
  });

  it("puts a trip before a block on the same day, and spans a block over its days", () => {
    const block = item({
      id: "blk",
      kind: "block",
      tripId: null,
      tripRef: null,
      guestName: null,
      busyKind: "OWNER_USE",
      startsAt: new Date("2026-11-07T05:00:00Z"),
      endsAt: new Date("2026-11-10T05:00:00Z"),
    });
    const weeks = boatMonthWeeks(days, [block, item({})], NY, "2026-11-05");
    const sat = weeks[0][6];
    expect(sat?.top).toMatchObject({ kind: "trip", text: "KOS-1042", tripId: "t1" });
    expect(sat?.label).toContain("KOS-1042");
    expect(weeks[1][1]?.top).toMatchObject({ kind: "block", id: "blk" });
    expect(weeks[1][2]?.top).toBeNull();
  });

  it("names a hold by why it's held", () => {
    const hold = item({ kind: "hold", busyKind: "QUOTE_HOLD" });
    expect(boatMonthWeeks(days, [hold], NY, "2026-11-05")[0][6]?.top?.text).toBe("Quote sent");
  });
});

describe("rates on the boat page", () => {
  const rate = (r: Partial<SavedRate>): SavedRate => ({
    id: "r1",
    unit: "HOUR",
    quantity: 2,
    label: null,
    ownerNetCents: 130_000,
    guestPriceCents: 149_500,
    guestPriceSetByStaff: false,
    isActive: true,
    ...r,
  });
  const o = { markupPercent: 15, roundToCents: 500, ownerIsHouse: false };

  it("shows a net, its guest price and the margin, and moves a following price with a new margin", () => {
    expect(rateViews([rate({})], o)[0]).toMatchObject({
      netCents: 130_000,
      guestCents: 149_500,
      marginCents: 19_500,
      setByHand: false,
    });
    expect(rateViews([rate({})], { ...o, markupPercent: 20 })[0].guestCents).toBe(156_000);
  });

  it("keeps a price set by hand, and flags an owner's rate with no net", () => {
    const byHand = rateViews(
      [rate({ ownerNetCents: null, guestPriceCents: 575_000, guestPriceSetByStaff: true })],
      { ...o, markupPercent: 20 }
    )[0];
    expect(byHand).toMatchObject({
      guestCents: 575_000,
      setByHand: true,
      marginCents: null,
      cantQuote: true,
    });
    expect(
      rateViews([rate({ ownerNetCents: null, guestPriceSetByStaff: true })], {
        ...o,
        ownerIsHouse: true,
      })[0].cantQuote
    ).toBe(false);
  });

  it("with the net hidden from the viewer, shows the saved price and no margin, still quotable", () => {
    const hidden = rateViews([rate({ ownerNetCents: null, hasOwnerNet: true })], {
      ...o,
      markupPercent: 0,
    })[0];
    expect(hidden).toMatchObject({
      netCents: null,
      guestCents: 149_500,
      setByHand: false,
      marginCents: null,
      cantQuote: false,
    });
    expect(rateViews([rate({ ownerNetCents: null, hasOwnerNet: false })], o)[0].cantQuote).toBe(
      true
    );
  });

  it("fills missing nets from guest prices, rounded down to the step", () => {
    const rates = [
      rate({}),
      rate({ id: "r2", ownerNetCents: null, guestPriceCents: 575_000, guestPriceSetByStaff: true }),
    ];
    // $5,750 ÷ 1.15 = $5,000
    expect(fillNets(rates, o)).toEqual([{ id: "r2", netCents: 500_000 }]);
    // $1,000 ÷ 1.15 = $869.56…, down to $865
    expect(
      fillNets(
        [rate({ ownerNetCents: null, guestPriceCents: 100_000, guestPriceSetByStaff: true })],
        o
      )[0].netCents
    ).toBe(86_500);
    expect(fillNets(rates, { ...o, ownerIsHouse: true })).toEqual([]);
  });

  it("saves every rate, keeping guest prices as they were", () => {
    const rates = [
      rate({}),
      rate({
        id: "r2",
        quantity: 10,
        ownerNetCents: null,
        guestPriceCents: 575_000,
        guestPriceSetByStaff: true,
      }),
    ];
    expect(ratesToSave(rates, new Map([["r2", 500_000]]))).toEqual([
      {
        id: "r1",
        unit: "HOUR",
        quantity: 2,
        label: null,
        ownerNetCents: 130_000,
        guestPriceCents: null,
        isActive: true,
      },
      {
        id: "r2",
        unit: "HOUR",
        quantity: 10,
        label: null,
        ownerNetCents: 500_000,
        guestPriceCents: 575_000,
        isActive: true,
      },
    ]);
  });

  it("keeps today's guest price on a rate getting its first net, even one not flagged as set by hand", () => {
    const old = rate({
      ownerNetCents: null,
      guestPriceCents: 100_000,
      guestPriceSetByStaff: false,
    });
    expect(ratesToSave([old], new Map([["r1", 86_500]]))[0]).toMatchObject({
      ownerNetCents: 86_500,
      guestPriceCents: 100_000,
    });
  });
});

describe("booking rule words", () => {
  it("says the hours trips may run", () => {
    expect(hoursLabel(480, 1260)).toBe("8 AM–9 PM");
    expect(hoursLabel(510, 1440)).toBe("8:30 AM–midnight");
    expect(hoursLabel(null, null)).toBe("Any time");
    expect(clockLabel(720)).toBe("noon");
    expect(clockLabel(780)).toBe("1 PM");
  });

  it("says a turnaround", () => {
    expect(minutesText(0)).toBe("None");
    expect(minutesText(45)).toBe("45 min");
    expect(minutesText(60)).toBe("1 hour");
    expect(minutesText(90)).toBe("1 h 30 min");
    expect(minutesText(120)).toBe("2 hours");
  });
});

describe("formatBlockRange", () => {
  it("says whole days, one day, or times on the boat's clock", () => {
    expect(
      formatBlockRange(new Date("2026-11-20T05:00:00Z"), new Date("2026-11-21T05:00:00Z"), NY)
    ).toBe("Nov 20, all day");
    expect(
      formatBlockRange(new Date("2026-11-20T05:00:00Z"), new Date("2026-11-23T05:00:00Z"), NY)
    ).toBe("Nov 20 – Nov 22");
    expect(
      formatBlockRange(new Date("2026-11-20T14:00:00Z"), new Date("2026-11-20T18:00:00Z"), NY)
    ).toBe("Nov 20, 9:00 AM – 1:00 PM");
  });

  it("names the clock for an owner, and for staff when it isn't theirs", () => {
    const at = [new Date("2026-11-20T15:00:00Z"), new Date("2026-11-20T19:00:00Z")] as const;
    expect(formatBlockRange(...at, NY, "always")).toBe("Nov 20, 10:00 AM – 2:00 PM EST");
    expect(formatBlockRange(...at, "America/Chicago")).toBe("Nov 20, 9:00 AM – 1:00 PM CST");
    // A whole day has no hour to misread.
    expect(
      formatBlockRange(
        new Date("2026-11-20T06:00:00Z"),
        new Date("2026-11-21T06:00:00Z"),
        "America/Chicago"
      )
    ).toBe("Nov 20, all day");
  });
});
