import { describe, expect, it } from "vitest";
import { checkBoatWindow, type BoatRuleFacts } from "@/features/trips/domain/boat-rules";
import type { BoatBookingOptions, BookableRate } from "../my-trips.types";
import { formatStartMinute } from "@/features/availability/domain/slot";
import {
  bookingHref,
  clashes,
  fitsBoatRules,
  lastsHours,
  parseBusyWindows,
  parseDayStatuses,
  rateEndsAt,
  startTimesFor,
} from "./booking-time";

const TZ = "America/New_York";

const fourHours: BookableRate = {
  rateId: "r4",
  unit: "HOUR",
  quantity: 4,
  label: "4 hours",
  hours: 4,
  days: null,
  charterCents: 100_000,
  serviceFeeCents: 3_990,
  allInCents: 103_990,
  instant: true,
};
const oneDay: BookableRate = {
  ...fourHours,
  rateId: "d1",
  unit: "DAY",
  quantity: 1,
  label: "1 day",
  hours: null,
  days: 1,
};

function options(patch: Partial<BoatBookingOptions> = {}): BoatBookingOptions {
  return {
    boatId: "b1",
    timezone: TZ,
    capacity: 12,
    bookable: true,
    turnaroundMinutes: 60,
    advanceNoticeHours: null,
    operatingStartMinute: 9 * 60,
    operatingEndMinute: 18 * 60,
    cleaningFeeCents: 0,
    rates: [fourHours, oneDay],
    fromCents: 103_990,
    ...patch,
  };
}

/** The server's rules for the same boat, to check the form agrees with them. */
function facts(o: BoatBookingOptions): BoatRuleFacts {
  return {
    boatId: o.boatId,
    name: "Sea Breeze",
    active: true,
    regionId: "miami",
    timezone: o.timezone,
    capacity: o.capacity,
    minRentalHours: null,
    advanceNoticeHours: o.advanceNoticeHours,
    operatingStartMinute: o.operatingStartMinute,
    operatingEndMinute: o.operatingEndMinute,
    insuranceExpiry: null,
    instantBook: true,
    turnaroundMinutes: o.turnaroundMinutes,
    ownerAccountId: "house",
    ownerIsHouse: true,
    markupPercent: 15,
    cleaningFeeCents: null,
    rates: [],
  };
}

const NOW = new Date("2026-11-01T12:00:00Z"); // 8:00 AM in New York

describe("rateEndsAt", () => {
  it("adds hours on the clock", () => {
    const start = new Date("2026-11-10T15:00:00Z");
    expect(rateEndsAt(start, fourHours, TZ).toISOString()).toBe("2026-11-10T19:00:00.000Z");
  });

  it("adds days on the calendar, across a DST change", () => {
    // 10:00 AM EDT on Oct 31 → 10:00 AM EST on Nov 1 (DST ends overnight): 25 hours.
    const start = new Date("2026-10-31T14:00:00Z");
    expect(rateEndsAt(start, oneDay, TZ).toISOString()).toBe("2026-11-01T15:00:00.000Z");
  });
});

describe("lastsHours", () => {
  // 10 AM on Saturday, the night before the clocks go forward and back in New York.
  const spring = new Date("2027-03-13T15:00:00Z");
  const fall = new Date("2027-11-06T14:00:00Z");
  const at = (iso: string) => new Date(iso);

  it("counts to the same clock time the next day as a day, though it's 23 hours", () => {
    expect(lastsHours(spring, at("2027-03-14T14:00:00Z"), 24, TZ)).toBe(true);
    expect(lastsHours(spring, at("2027-03-14T13:30:00Z"), 24, TZ)).toBe(false);
    // Two days and half: 48 on the calendar is 47 real hours, the rest is real.
    expect(lastsHours(spring, at("2027-03-15T14:00:00Z"), 48, TZ)).toBe(true);
    expect(lastsHours(spring, at("2027-03-15T16:00:00Z"), 50, TZ)).toBe(true);
    expect(lastsHours(spring, at("2027-03-15T15:00:00Z"), 50, TZ)).toBe(false);
  });

  it("takes 24 real hours as a day when the clocks go back", () => {
    expect(lastsHours(fall, at("2027-11-07T14:00:00Z"), 24, TZ)).toBe(true);
    expect(lastsHours(fall, at("2027-11-07T13:30:00Z"), 24, TZ)).toBe(false);
  });

  it("counts under a day in real hours, across the change too", () => {
    // 11 PM to 4 AM reads as five hours on the clock and is four.
    const late = at("2027-03-14T04:00:00Z");
    expect(lastsHours(late, at("2027-03-14T08:00:00Z"), 4, TZ)).toBe(true);
    expect(lastsHours(late, at("2027-03-14T08:00:00Z"), 5, TZ)).toBe(false);
    // The same day in July: 23 hours is no day.
    const july = at("2027-07-10T14:00:00Z");
    expect(lastsHours(july, at("2027-07-11T13:00:00Z"), 24, TZ)).toBe(false);
  });
});

describe("fitsBoatRules", () => {
  it("agrees with the server's operating hours and notice", () => {
    const o = options({ advanceNoticeHours: 24 });
    const cases: [string, number][] = [
      ["2026-11-03T14:00:00Z", 4], // 9 AM–1 PM: fits
      ["2026-11-03T13:30:00Z", 4], // 8:30 AM: before opening
      ["2026-11-03T21:00:00Z", 4], // 4 PM–8 PM: past closing
      ["2026-11-01T20:00:00Z", 4], // inside the 24 hours' notice
    ];
    for (const [iso, hours] of cases) {
      const startsAt = new Date(iso);
      const endsAt = new Date(startsAt.getTime() + hours * 3_600_000);
      const server = checkBoatWindow({
        boat: facts(o),
        tripRegionId: "miami",
        startsAt,
        endsAt,
        guestCount: 2,
        now: NOW,
        mode: "guest",
        instantBook: false,
      });
      expect(fitsBoatRules(o, startsAt, endsAt, NOW)).toBe(server.length === 0);
    }
  });

  it("takes any time when the boat has no hours", () => {
    const o = options({ operatingStartMinute: null, operatingEndMinute: null });
    const startsAt = new Date("2026-11-04T03:00:00Z");
    expect(fitsBoatRules(o, startsAt, new Date(startsAt.getTime() + 4 * 3_600_000), NOW)).toBe(
      true
    );
    expect(
      fitsBoatRules(o, new Date("2026-10-30T12:00:00Z"), new Date("2026-10-30T16:00:00Z"), NOW)
    ).toBe(false);
  });
});

describe("clashes", () => {
  const busy = [
    { startsAt: new Date("2026-11-05T19:00:00Z"), busyUntil: new Date("2026-11-05T23:00:00Z") },
  ];

  it("counts the new trip's turnaround after its end", () => {
    const startsAt = new Date("2026-11-05T15:00:00Z");
    // Ends 18:30, + 60 minutes turnaround = 19:30: over the busy start.
    expect(clashes(startsAt, new Date("2026-11-05T18:30:00Z"), 60, busy)).toBe(true);
    // Ends 18:00, + 60 = 19:00: touches, doesn't overlap ([) ranges).
    expect(clashes(startsAt, new Date("2026-11-05T18:00:00Z"), 60, busy)).toBe(false);
  });

  it("is clear after the busy window ends", () => {
    expect(
      clashes(new Date("2026-11-05T23:00:00Z"), new Date("2026-11-06T01:00:00Z"), 60, busy)
    ).toBe(false);
  });
});

describe("startTimesFor", () => {
  it("offers half hours that end by closing, clear of busy time", () => {
    const o = options({ turnaroundMinutes: 0 });
    const clock = (busy: { startsAt: Date; busyUntil: Date }[]) =>
      startTimesFor("2026-11-05", o, fourHours, busy, NOW).map((t) => formatStartMinute(t.minute));
    // 9 AM to 6 PM EST: a 4-hour trip starts at 2 PM at the latest.
    expect(clock([])).toEqual([
      "09:00",
      "09:30",
      "10:00",
      "10:30",
      "11:00",
      "11:30",
      "12:00",
      "12:30",
      "13:00",
      "13:30",
      "14:00",
    ]);
    // Busy 1 PM to 3 PM EST: only 9:00 (back by 1 PM) is left.
    const busy = [
      { startsAt: new Date("2026-11-05T18:00:00Z"), busyUntil: new Date("2026-11-05T20:00:00Z") },
    ];
    expect(clock(busy)).toEqual(["09:00"]);
  });

  it("offers a day the same start times on the nights the clocks change", () => {
    const count = (date: string, timezone: string) =>
      startTimesFor(date, options({ timezone }), oneDay, [], NOW).length;
    const usual = count("2027-03-06", TZ);
    expect(usual).toBe(17); // 9:30 AM to 5:30 PM, back after opening the next day
    expect(count("2027-03-13", TZ)).toBe(usual); // 23 hours
    expect(count("2027-11-06", TZ)).toBe(usual); // 25 hours
    expect(count("2027-03-27", "Europe/Athens")).toBe(usual);
    expect(count("2027-10-30", "Europe/Athens")).toBe(usual);
  });

  it("offers the server's rules a day it takes on those nights", () => {
    for (const date of ["2027-03-13", "2027-11-06"]) {
      const o = options();
      const times = startTimesFor(date, o, oneDay, [], NOW);
      expect(times.length).toBeGreaterThan(0);
      for (const t of times) {
        expect(
          checkBoatWindow({
            boat: { ...facts(o), minRentalHours: 24 },
            tripRegionId: "miami",
            startsAt: t.startsAt,
            endsAt: t.endsAt,
            guestCount: 2,
            now: NOW,
            mode: "guest",
            instantBook: false,
          })
        ).toEqual([]);
      }
    }
  });

  it("offers nothing on a day already past", () => {
    expect(startTimesFor("2026-10-30", options(), fourHours, [], NOW)).toEqual([]);
  });
});

describe("parsing the public availability routes", () => {
  it("reads the busy windows, and skips a row it can't read", () => {
    const parsed = parseBusyWindows({
      windows: [
        { startsAt: "2026-11-05T18:00:00Z", busyUntil: "2026-11-05T20:00:00Z" },
        { startsAt: "2026-11-06T18:00:00Z", busyUntil: "2026-11-06T21:00:00Z" },
        { startsAt: "nonsense" },
      ],
    });
    expect(parsed).toHaveLength(2);
    expect(parsed[1].busyUntil.toISOString()).toBe("2026-11-06T21:00:00.000Z");
    expect(parseBusyWindows(null)).toEqual([]);
  });

  it("reads the days that aren't free", () => {
    const days = parseDayStatuses({
      days: [
        { date: "2026-11-06", status: "busy" },
        { date: "2026-11-07", status: "partial" },
        { date: "2026-11-08", status: "available" },
      ],
    });
    expect(days.get("2026-11-06")).toBe("busy");
    expect(days.get("2026-11-07")).toBe("partial");
    expect(days.has("2026-11-08")).toBe(false);
  });
});

describe("bookingHref", () => {
  it("carries the time and guests", () => {
    const href = bookingHref("b1", {
      startsAt: new Date("2026-11-05T14:00:00Z"),
      endsAt: new Date("2026-11-05T18:00:00Z"),
      guests: 4,
    });
    const url = new URL(href, "https://kosyachts.com");
    expect(url.pathname).toBe("/bookings/b1/details");
    expect(url.searchParams.get("guests")).toBe("4");
    expect(url.searchParams.get("start")).toBe("2026-11-05T14:00:00.000Z");
  });
});
