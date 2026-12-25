import { describe, expect, it } from "vitest";
import type { RuleViolation } from "@/shared/lib/errors";
import { checkBoatWindow, type BoatRuleFacts } from "./boat-rules";

const boat = (b: Partial<BoatRuleFacts> = {}): BoatRuleFacts => ({
  boatId: "b1",
  name: "Azimut 55",
  active: true,
  regionId: "miami",
  timezone: "America/New_York",
  capacity: 12,
  minRentalHours: 3,
  advanceNoticeHours: 24,
  operatingStartMinute: 8 * 60,
  operatingEndMinute: 20 * 60,
  insuranceExpiry: new Date("2027-01-01T00:00:00Z"),
  instantBook: true,
  turnaroundMinutes: 60,
  ownerAccountId: "owner-1",
  ownerIsHouse: false,
  markupPercent: 15,
  cleaningFeeCents: 15_000,
  rates: [
    {
      id: "h4",
      unit: "HOUR",
      quantity: 4,
      guestPriceCents: 120_000,
      ownerNetCents: 100_000,
      isActive: true,
    },
    {
      id: "h6",
      unit: "HOUR",
      quantity: 6,
      guestPriceCents: 170_000,
      ownerNetCents: null,
      isActive: true,
    },
  ],
  ...b,
});

const NOW = new Date("2026-07-01T12:00:00Z");
/** 10:00–14:00 EDT on 2026-07-10. */
const START = new Date("2026-07-10T14:00:00Z");
const END = new Date("2026-07-10T18:00:00Z");

type Input = Parameters<typeof checkBoatWindow>[0];
const check = (i: Partial<Input> = {}) =>
  checkBoatWindow({
    boat: boat(),
    tripRegionId: null,
    startsAt: START,
    endsAt: END,
    guestCount: 6,
    now: NOW,
    mode: "guest",
    instantBook: true,
    ...i,
  });
const codes = (v: RuleViolation[]) => v.map((x) => x.code);
const only = (v: RuleViolation[], code: string) => v.find((x) => x.code === code);

describe("checkBoatWindow", () => {
  it("passes a good Instant Book", () => {
    expect(check()).toEqual([]);
  });

  describe("hard in both modes", () => {
    for (const mode of ["guest", "staff"] as const) {
      it(`BAD_RANGE (${mode}), skipping the checks that need a length`, () => {
        const v = check({ mode, endsAt: START, boat: boat({ minRentalHours: 99 }) });
        expect(codes(v)).toEqual(["BAD_RANGE"]);
        expect(v[0]).toEqual({
          code: "BAD_RANGE",
          message: "The trip has to end after it starts.",
          hard: true,
        });
        expect(codes(check({ mode, endsAt: new Date("2026-07-10T13:00:00Z") }))).toEqual([
          "BAD_RANGE",
        ]);
        expect(codes(check({ mode, startsAt: new Date(Number.NaN) }))).toEqual(["BAD_RANGE"]);
      });

      it(`IN_PAST (${mode})`, () => {
        const v = check({ mode, now: new Date("2026-07-10T15:00:00Z") });
        expect(only(v, "IN_PAST")).toEqual({
          code: "IN_PAST",
          message: "That time has already passed.",
          hard: true,
        });
      });

      it(`INACTIVE (${mode})`, () => {
        expect(only(check({ mode, boat: boat({ active: false }) }), "INACTIVE")).toEqual({
          code: "INACTIVE",
          message: "Azimut 55 isn't taking bookings.",
          hard: true,
        });
      });

      it(`NO_REGION (${mode})`, () => {
        const v = check({ mode, boat: boat({ regionId: null }), tripRegionId: "miami" });
        expect(codes(v)).toEqual(["NO_REGION"]);
        expect(v[0].hard).toBe(true);
      });

      it(`REGION_MISMATCH (${mode})`, () => {
        const v = check({ mode, tripRegionId: "chicago" });
        expect(v).toEqual([
          {
            code: "REGION_MISMATCH",
            message: "Azimut 55 is in a different region from the rest of this trip.",
            hard: true,
          },
        ]);
        expect(check({ mode, tripRegionId: "miami" })).toEqual([]);
      });

      it(`OVER_CAPACITY (${mode})`, () => {
        expect(check({ mode, guestCount: 12 })).toEqual([]);
        expect(check({ mode, guestCount: 13 })).toEqual([
          { code: "OVER_CAPACITY", message: "Azimut 55 takes up to 12 guests.", hard: true },
        ]);
        expect(
          only(check({ mode, guestCount: 2, boat: boat({ capacity: 1 }) }), "OVER_CAPACITY")
            ?.message
        ).toBe("Azimut 55 takes up to 1 guest.");
      });

      it(`INSURANCE_EXPIRED (${mode})`, () => {
        expect(
          check({ mode, boat: boat({ insuranceExpiry: new Date("2026-06-30T00:00:00Z") }) })
        ).toEqual([
          { code: "INSURANCE_EXPIRED", message: "Azimut 55's insurance has expired.", hard: true },
        ]);
        expect(check({ mode, boat: boat({ insuranceExpiry: null }) })).toEqual([]);
      });
    }
  });

  describe("hard for guests, a warning for staff", () => {
    it("BELOW_MIN_HOURS", () => {
      const twoHours = { endsAt: new Date("2026-07-10T16:00:00Z"), instantBook: false };
      const message = "Azimut 55 books for at least 3 hours.";
      expect(check(twoHours)).toEqual([{ code: "BELOW_MIN_HOURS", message, hard: true }]);
      expect(check({ ...twoHours, mode: "staff" })).toEqual([
        { code: "BELOW_MIN_HOURS", message, hard: false },
      ]);
      expect(check({ ...twoHours, boat: boat({ minRentalHours: null }) })).toEqual([]);
      expect(
        only(check({ ...twoHours, boat: boat({ minRentalHours: 1 }) }), "BELOW_MIN_HOURS")
      ).toBeUndefined();
    });

    it("OUTSIDE_HOURS", () => {
      const early = {
        startsAt: new Date("2026-07-10T11:00:00Z"),
        endsAt: new Date("2026-07-10T15:00:00Z"),
      }; // 7–11 AM
      const message = "Azimut 55 runs from 8:00 AM to 8:00 PM.";
      expect(check({ ...early, instantBook: false })).toEqual([
        { code: "OUTSIDE_HOURS", message, hard: true },
      ]);
      expect(check({ ...early, mode: "staff" })).toEqual([
        { code: "OUTSIDE_HOURS", message, hard: false },
      ]);
      expect(
        check({
          ...early,
          boat: boat({ operatingStartMinute: null, operatingEndMinute: null }),
          instantBook: false,
        })
      ).toEqual([]);
    });

    it("INSIDE_NOTICE", () => {
      const soon = { now: new Date("2026-07-09T15:00:00Z"), instantBook: false };
      const message = "Azimut 55 has to be booked at least 24 hours ahead.";
      expect(check(soon)).toEqual([{ code: "INSIDE_NOTICE", message, hard: true }]);
      expect(check({ ...soon, mode: "staff" })).toEqual([
        { code: "INSIDE_NOTICE", message, hard: false },
      ]);
      expect(check({ now: new Date("2026-07-09T14:00:00Z") })).toEqual([]);
      expect(check({ ...soon, boat: boat({ advanceNoticeHours: null }) })).toEqual([]);
      expect(
        only(check({ ...soon, boat: boat({ advanceNoticeHours: 1 }) }), "INSIDE_NOTICE")
      ).toBeUndefined();
      expect(
        only(
          check({ now: new Date("2026-07-10T13:30:00Z"), boat: boat({ advanceNoticeHours: 1 }) }),
          "INSIDE_NOTICE"
        )?.message
      ).toBe("Azimut 55 has to be booked at least 1 hour ahead.");
    });
  });

  describe("operating hours on the boat's wall clock", () => {
    const at = (startsAt: string, endsAt: string, b: Partial<BoatRuleFacts> = {}) =>
      codes(
        check({
          startsAt: new Date(startsAt),
          endsAt: new Date(endsAt),
          now: new Date("2026-01-01T00:00:00Z"),
          instantBook: false,
          mode: "staff",
          boat: boat({ minRentalHours: null, ...b }),
        })
      );

    it("allows a trip exactly inside the hours", () => {
      expect(at("2026-07-10T12:00:00Z", "2026-07-11T00:00:00Z")).toEqual([]); // 8 AM – 8 PM EDT
    });

    it("refuses a trip that ends after closing", () => {
      expect(at("2026-07-10T20:00:00Z", "2026-07-11T01:00:00Z")).toEqual(["OUTSIDE_HOURS"]); // 4–9 PM
    });

    it("reads the wall clock on a DST day", () => {
      // 2026-03-08, clocks forward at 2 AM: 9 AM – 1 PM EDT is inside 8–8.
      expect(at("2026-03-08T13:00:00Z", "2026-03-08T17:00:00Z")).toEqual([]);
      // 7:30 AM EDT is before opening, though only 6.5 hours after midnight.
      expect(at("2026-03-08T11:30:00Z", "2026-03-08T15:00:00Z")).toEqual(["OUTSIDE_HOURS"]);
    });

    it("takes a day over the night the clocks go forward, which is 23 hours", () => {
      const oneDay = { minRentalHours: 24 };
      // Sat 10 AM EST – Sun 10 AM EDT, then the same in Athens.
      expect(at("2027-03-13T15:00:00Z", "2027-03-14T14:00:00Z", oneDay)).toEqual([]);
      expect(
        at("2027-03-27T08:00:00Z", "2027-03-28T07:00:00Z", {
          ...oneDay,
          timezone: "Europe/Athens",
        })
      ).toEqual([]);
      // 25 hours when they go back.
      expect(at("2027-11-06T14:00:00Z", "2027-11-07T15:00:00Z", oneDay)).toEqual([]);
      // An hour short of a day on the clock is still short, and still a night away.
      expect(at("2027-03-13T15:00:00Z", "2027-03-14T13:00:00Z", oneDay)).toEqual([
        "BELOW_MIN_HOURS",
        "OUTSIDE_HOURS",
      ]);
    });

    it("counts a minimum under a day in real hours on that night", () => {
      const allDay = { operatingStartMinute: 0, operatingEndMinute: 1440, minRentalHours: 5 };
      // 11 PM – 4 AM on the clock is four hours.
      expect(at("2027-03-14T04:00:00Z", "2027-03-14T08:00:00Z", allDay)).toEqual([
        "BELOW_MIN_HOURS",
      ]);
      expect(at("2027-03-14T04:00:00Z", "2027-03-14T09:00:00Z", allDay)).toEqual([]);
    });

    it("lets a trip end at midnight when the boat runs until midnight", () => {
      const late = { operatingStartMinute: 18 * 60, operatingEndMinute: 1440 };
      expect(at("2026-07-10T22:00:00Z", "2026-07-11T04:00:00Z", late)).toEqual([]); // 6 PM – midnight
      expect(at("2026-07-10T22:00:00Z", "2026-07-11T04:00:00Z")).toEqual(["OUTSIDE_HOURS"]); // closes at 8
    });

    it("refuses a short trip across midnight unless the boat runs all day", () => {
      expect(
        at("2026-07-10T23:00:00Z", "2026-07-11T05:00:00Z", {
          operatingStartMinute: 18 * 60,
          operatingEndMinute: 1440,
        })
      ).toEqual(["OUTSIDE_HOURS"]);
      expect(
        at("2026-07-10T23:00:00Z", "2026-07-11T05:00:00Z", {
          operatingStartMinute: 0,
          operatingEndMinute: 1440,
        })
      ).toEqual([]);
    });

    it("checks only the start and end of a trip of a day or more", () => {
      expect(at("2026-07-10T14:00:00Z", "2026-07-13T22:00:00Z")).toEqual([]); // Fri 10 AM – Mon 6 PM
      expect(at("2026-07-10T14:00:00Z", "2026-07-11T14:00:00Z")).toEqual([]); // 24 hours, 10 AM – 10 AM
      expect(at("2026-07-10T14:00:00Z", "2026-07-13T02:00:00Z")).toEqual(["OUTSIDE_HOURS"]); // ends 10 PM
      expect(at("2026-07-10T10:00:00Z", "2026-07-13T22:00:00Z")).toEqual(["OUTSIDE_HOURS"]); // starts 6 AM
      expect(at("2026-07-11T02:00:00Z", "2026-07-13T22:00:00Z")).toEqual(["OUTSIDE_HOURS"]); // starts 10 PM
      expect(at("2026-07-10T14:00:00Z", "2026-07-13T10:00:00Z")).toEqual(["OUTSIDE_HOURS"]); // ends 6 AM
      expect(at("2026-07-11T02:00:00Z", "2026-07-13T10:00:00Z")).toEqual(["OUTSIDE_HOURS"]); // Fri 10 PM – Mon 6 AM
    });

    it("refuses a trip of a day or more that starts at closing or ends at opening", () => {
      expect(at("2026-07-11T00:00:00Z", "2026-07-13T22:00:00Z")).toEqual(["OUTSIDE_HOURS"]); // starts 8 PM
      expect(at("2026-07-10T14:00:00Z", "2026-07-13T12:00:00Z")).toEqual(["OUTSIDE_HOURS"]); // ends 8 AM
      expect(at("2026-07-10T12:00:00Z", "2026-07-13T00:00:00Z")).toEqual([]); // Fri 8 AM – Sun 8 PM
    });

    it("lets a trip of a day or more end at midnight when the boat runs until midnight", () => {
      const late = { operatingStartMinute: 18 * 60, operatingEndMinute: 1440 };
      expect(at("2026-07-10T22:00:00Z", "2026-07-13T04:00:00Z", late)).toEqual([]); // Fri 6 PM – Mon midnight
    });

    it("words noon, midnight and afternoons", () => {
      const msg = (b: Partial<BoatRuleFacts>) =>
        only(
          check({
            startsAt: new Date("2026-07-10T11:00:00Z"),
            endsAt: new Date("2026-07-10T15:00:00Z"),
            boat: boat(b),
          }),
          "OUTSIDE_HOURS"
        )?.message;
      expect(msg({ operatingStartMinute: 720, operatingEndMinute: 1440 })).toBe(
        "Azimut 55 runs from noon to midnight."
      );
      expect(msg({ operatingStartMinute: 750, operatingEndMinute: 1439 })).toBe(
        "Azimut 55 runs from 12:30 PM to 11:59 PM."
      );
      expect(msg({ operatingStartMinute: 30, operatingEndMinute: 420 })).toBe(
        "Azimut 55 runs from 12:30 AM to 7:00 AM."
      );
    });
  });

  describe("hard for a guest booking instantly, never checked otherwise", () => {
    it("NOT_INSTANT_BOOK", () => {
      const v = check({ boat: boat({ instantBook: false }) });
      expect(v).toEqual([
        {
          code: "NOT_INSTANT_BOOK",
          message: "Azimut 55 can't be booked instantly. Send a request instead.",
          hard: true,
        },
      ]);
    });

    it("NO_RATE", () => {
      const fiveHours = { endsAt: new Date("2026-07-10T19:00:00Z") };
      expect(check(fiveHours)).toEqual([
        {
          code: "NO_RATE",
          message: "Azimut 55 has no price for a trip of this length.",
          hard: true,
        },
      ]);
    });

    it("NO_OWNER_NET, but not on a house boat", () => {
      const sixHours = { endsAt: new Date("2026-07-10T20:00:00Z") };
      expect(check(sixHours)).toEqual([
        {
          code: "NO_OWNER_NET",
          message: "Azimut 55 can't be booked instantly yet. Send a request instead.",
          hard: true,
        },
      ]);
      expect(check({ ...sixHours, boat: boat({ ownerIsHouse: true }) })).toEqual([]);
    });

    it("skips them for staff, for a request to book, and on a bad range", () => {
      const broken = {
        boat: boat({ instantBook: false, rates: [] }),
        endsAt: new Date("2026-07-10T19:00:00Z"),
      };
      expect(check({ ...broken, mode: "staff" })).toEqual([]);
      expect(check({ ...broken, mode: "staff", instantBook: false })).toEqual([]);
      expect(check({ ...broken, instantBook: false })).toEqual([]);
      expect(codes(check({ ...broken, endsAt: START }))).toEqual(["BAD_RANGE", "NOT_INSTANT_BOOK"]);
    });
  });

  it("reports every broken rule at once", () => {
    const v = check({
      boat: boat({
        active: false,
        insuranceExpiry: new Date("2026-01-01T00:00:00Z"),
        instantBook: false,
      }),
      tripRegionId: "greece",
      guestCount: 30,
      startsAt: new Date("2026-07-01T11:00:00Z"),
      endsAt: new Date("2026-07-01T12:00:00Z"),
    });
    expect(codes(v)).toEqual([
      "IN_PAST",
      "INACTIVE",
      "REGION_MISMATCH",
      "OVER_CAPACITY",
      "INSURANCE_EXPIRED",
      "BELOW_MIN_HOURS",
      "OUTSIDE_HOURS",
      "INSIDE_NOTICE",
      "NOT_INSTANT_BOOK",
      "NO_RATE",
    ]);
    expect(v.every((x) => x.hard)).toBe(true);
  });
});
