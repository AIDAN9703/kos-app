import { describe, expect, it } from "vitest";
import { checkBoatWindow, type BoatRuleFacts } from "@/features/trips/domain/boat-rules";
import type { BoatBookingOptions, BookableRate } from "../../my-trips.types";
import {
  bookingHref,
  clashes,
  fitsBoatRules,
  minutesToClock,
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
    name: "Sea Breeze",
    timezone: TZ,
    capacity: 12,
    instantBook: true,
    bookable: true,
    turnaroundMinutes: 60,
    minRentalHours: null,
    advanceNoticeHours: null,
    operatingStartMinute: 9 * 60,
    operatingEndMinute: 18 * 60,
    cleaningFeeCents: 0,
    serviceFeeBps: 399,
    depositBps: 5000,
    rates: [fourHours, oneDay],
    fromCents: 103_990,
    ...patch,
  };
}

/** The server's rules for the same boat, to check the form agrees with them. */
function facts(o: BoatBookingOptions): BoatRuleFacts {
  return {
    boatId: o.boatId,
    name: o.name,
    active: true,
    regionId: "miami",
    timezone: o.timezone,
    capacity: o.capacity,
    minRentalHours: o.minRentalHours,
    advanceNoticeHours: o.advanceNoticeHours,
    operatingStartMinute: o.operatingStartMinute,
    operatingEndMinute: o.operatingEndMinute,
    insuranceExpiry: null,
    instantBook: o.instantBook,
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
      startTimesFor("2026-11-05", o, fourHours, busy, NOW).map((t) => minutesToClock(t.minute));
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

  it("offers nothing on a day already past", () => {
    expect(startTimesFor("2026-10-30", options(), fourHours, [], NOW)).toEqual([]);
  });
});

describe("parsing the public availability routes", () => {
  it("reads busy windows in either shape", () => {
    const parsed = parseBusyWindows({
      conflicts: [
        { startTime: "2026-11-05T18:00:00Z", endTime: "2026-11-05T20:00:00Z" },
        { startsAt: "2026-11-06T18:00:00Z", busyUntil: "2026-11-06T21:00:00Z" },
        { startsAt: "nonsense" },
      ],
    });
    expect(parsed).toHaveLength(2);
    expect(parsed[1].busyUntil.toISOString()).toBe("2026-11-06T21:00:00.000Z");
    expect(parseBusyWindows(null)).toEqual([]);
  });

  it("reads day statuses, old and new words", () => {
    const days = parseDayStatuses({
      days: [
        { date: "2026-11-05T00:00:00.000Z", status: "booked" },
        { date: "2026-11-06", status: "busy" },
        { date: "2026-11-07", status: "partial" },
        { date: "2026-11-08", status: "available" },
      ],
    });
    expect(days.get("2026-11-05")).toBe("busy");
    expect(days.get("2026-11-06")).toBe("busy");
    expect(days.get("2026-11-07")).toBe("partial");
    expect(days.has("2026-11-08")).toBe(false);
  });
});

describe("bookingHref", () => {
  it("carries the time, guests and add-ons", () => {
    const href = bookingHref("b1", {
      startsAt: new Date("2026-11-05T14:00:00Z"),
      endsAt: new Date("2026-11-05T18:00:00Z"),
      guests: 4,
      addOns: [{ addOnId: "a1", quantity: 2 }],
    });
    const url = new URL(href, "https://kosyachts.com");
    expect(url.pathname).toBe("/bookings/b1/details");
    expect(url.searchParams.get("guests")).toBe("4");
    expect(JSON.parse(url.searchParams.get("addOns") ?? "[]")).toEqual([
      { addOnId: "a1", quantity: 2 },
    ]);
  });
});
