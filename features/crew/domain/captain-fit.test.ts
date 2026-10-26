import { describe, expect, it } from "vitest";
import {
  captainChoices,
  captainFit,
  matchesCaptain,
  nearWindow,
  type CaptainFacts,
  type CaptainSlot,
  type CaptainTrip,
} from "./captain-fit";

const MIAMI = "America/New_York";

/** Sun Nov 8 2026, 1:00–7:00 PM in Miami (EST, UTC-5). */
const slot: CaptainSlot = {
  tripBoatId: "tb-this",
  startsAt: new Date("2026-11-08T18:00:00Z"),
  endsAt: new Date("2026-11-09T00:00:00Z"),
  guestCount: 14,
  timezone: MIAMI,
  today: "2026-10-26",
};

function captain(over: Partial<CaptainFacts> = {}): CaptainFacts {
  return {
    userId: "dan",
    name: "Dan Ortiz",
    email: "dan@kos.test",
    licenseExpiry: new Date("2028-01-01T00:00:00Z"),
    maxPassengers: null,
    ...over,
  };
}

function trip(over: Partial<CaptainTrip> & Pick<CaptainTrip, "startsAt" | "endsAt">): CaptainTrip {
  return { captainUserId: "dan", tripBoatId: "tb-other", tripNumber: 1047, ...over };
}

const at = (iso: string) => new Date(iso);

describe("captainFit: free or busy on KOS-xxxx", () => {
  it("is free with nothing else on", () => {
    expect(captainFit(captain(), slot, [])).toEqual({ status: "free", note: null, warning: null });
  });

  it("is busy on a trip that overlaps, and names it with its times", () => {
    const t = trip({ startsAt: at("2026-11-08T17:00:00Z"), endsAt: at("2026-11-08T22:00:00Z") });
    expect(captainFit(captain(), slot, [t])).toEqual({
      status: "busy",
      reason: "On KOS-1047 · 12:00 PM – 5:00 PM",
    });
  });

  it("names every clash, without times, when there are several", () => {
    const trips = [
      trip({ startsAt: at("2026-11-08T17:00:00Z"), endsAt: at("2026-11-08T19:00:00Z") }),
      trip({
        tripBoatId: "tb-2",
        tripNumber: 1050,
        startsAt: at("2026-11-08T21:00:00Z"),
        endsAt: at("2026-11-08T22:00:00Z"),
      }),
      trip({
        tripBoatId: "tb-3",
        tripNumber: 1052,
        startsAt: at("2026-11-08T23:00:00Z"),
        endsAt: at("2026-11-09T02:00:00Z"),
      }),
    ];
    expect(captainFit(captain(), slot, trips)).toEqual({
      status: "busy",
      reason: "On KOS-1047, KOS-1050 and KOS-1052",
    });
  });

  it("names a trip ref once when a captain has two boats of one trip", () => {
    const trips = [
      trip({ startsAt: at("2026-11-08T17:00:00Z"), endsAt: at("2026-11-08T19:00:00Z") }),
      trip({
        tripBoatId: "tb-2",
        startsAt: at("2026-11-08T20:00:00Z"),
        endsAt: at("2026-11-08T21:00:00Z"),
      }),
    ];
    expect(captainFit(captain(), slot, trips)).toEqual({ status: "busy", reason: "On KOS-1047" });
  });

  it("isn't busy with this same trip boat, a trip that ends as this starts, or another captain's trip", () => {
    const trips = [
      trip({ tripBoatId: "tb-this", startsAt: slot.startsAt, endsAt: slot.endsAt }),
      trip({ startsAt: at("2026-11-08T10:00:00Z"), endsAt: at("2026-11-08T18:00:00Z") }),
      trip({
        captainUserId: "someone-else",
        tripBoatId: "tb-9",
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
      }),
    ];
    const fit = captainFit(captain(), slot, trips);
    expect(fit.status).toBe("free");
  });

  it("notes a trip ending up to 3 hours before, and one starting up to 3 hours after", () => {
    const trips = [
      trip({ startsAt: at("2026-11-08T13:00:00Z"), endsAt: at("2026-11-08T17:30:00Z") }),
      trip({
        tripBoatId: "tb-2",
        tripNumber: 1050,
        startsAt: at("2026-11-09T01:00:00Z"),
        endsAt: at("2026-11-09T04:00:00Z"),
      }),
    ];
    expect(captainFit(captain(), slot, trips)).toEqual({
      status: "free",
      note: "KOS-1047 ends 12:30 PM · KOS-1050 starts 8:00 PM",
      warning: null,
    });
  });

  it("says the weekday for a near trip on another day, and ignores ones further off", () => {
    const late: CaptainSlot = {
      ...slot,
      startsAt: at("2026-11-08T06:00:00Z"), // Sun 1:00 AM
      endsAt: at("2026-11-08T10:00:00Z"),
    };
    const trips = [
      trip({ startsAt: at("2026-11-08T02:00:00Z"), endsAt: at("2026-11-08T04:30:00Z") }), // Sat 11:30 PM
      trip({
        tripBoatId: "tb-2",
        tripNumber: 1050,
        startsAt: at("2026-11-08T13:01:00Z"), // 3h01 after: no note
        endsAt: at("2026-11-08T15:00:00Z"),
      }),
    ];
    expect(captainFit(captain(), late, trips)).toEqual({
      status: "free",
      note: "KOS-1047 ends Sat 11:30 PM",
      warning: null,
    });
  });

  it("warns, but still offers, a captain whose passenger limit is under the guests", () => {
    expect(captainFit(captain({ maxPassengers: 8 }), slot, [])).toEqual({
      status: "free",
      note: null,
      warning: "Takes up to 8 guests",
    });
    expect(captainFit(captain({ maxPassengers: 14 }), slot, []).status).toBe("free");
    expect(captainFit(captain({ maxPassengers: 14 }), slot, [])).toMatchObject({ warning: null });
  });
});

describe("captainFit: the license (rule 12.2)", () => {
  it("rules out a captain with no expiry on file", () => {
    expect(captainFit(captain({ licenseExpiry: null }), slot, [])).toEqual({
      status: "unlicensed",
      reason: "No license expiry on file",
    });
  });

  it("rules out a license that runs out before the trip's last local day", () => {
    expect(captainFit(captain({ licenseExpiry: at("2026-11-04T12:00:00Z") }), slot, [])).toEqual({
      status: "unlicensed",
      reason: "License ends Nov 4",
    });
    expect(captainFit(captain({ licenseExpiry: at("2026-10-02T12:00:00Z") }), slot, [])).toEqual({
      status: "unlicensed",
      reason: "License ended Oct 2",
    });
    expect(captainFit(captain({ licenseExpiry: at("2025-03-01T12:00:00Z") }), slot, [])).toEqual({
      status: "unlicensed",
      reason: "License ended Mar 1, 2025",
    });
  });

  it("accepts a license through the trip's day, by the local date", () => {
    // 2026-11-09T03:00Z is still Nov 8 in Miami: the trip's last day.
    expect(
      captainFit(captain({ licenseExpiry: at("2026-11-09T03:00:00Z") }), slot, []).status
    ).toBe("free");
    // The trip ends at midnight, so its last day is Nov 8 too.
    const toMidnight = { ...slot, endsAt: at("2026-11-09T05:00:00Z") };
    expect(
      captainFit(captain({ licenseExpiry: at("2026-11-08T15:00:00Z") }), toMidnight, []).status
    ).toBe("free");
  });

  it("names the license before a clash", () => {
    const t = trip({ startsAt: slot.startsAt, endsAt: slot.endsAt });
    expect(captainFit(captain({ licenseExpiry: null }), slot, [t]).status).toBe("unlicensed");
  });
});

describe("captainChoices", () => {
  const busyTrip = trip({
    captainUserId: "busy",
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
  });
  const captains = [
    captain({ userId: "zed", name: "Zed Young" }),
    captain({ userId: "busy", name: "Al Busy" }),
    captain({ userId: "lic", name: "Abe Lapsed", licenseExpiry: null }),
    captain({ userId: "warn", name: "Bo Small", maxPassengers: 6 }),
    captain({ userId: "amy", name: "amy Free" }),
    captain({ userId: "on", name: "Already On" }),
  ];

  it("puts free captains first, then the ones that ask first, then busy, then unlicensed", () => {
    const list = captainChoices(captains, slot, [busyTrip], { except: "on" });
    expect(list.map((c) => [c.userId, c.fit.status])).toEqual([
      ["amy", "free"],
      ["zed", "free"],
      ["warn", "free"],
      ["busy", "busy"],
      ["lic", "unlicensed"],
    ]);
  });

  it("keeps everyone when nobody is on the boat yet", () => {
    expect(captainChoices(captains, slot, [])).toHaveLength(6);
    expect(captainChoices([], slot, [])).toEqual([]);
  });
});

describe("nearWindow and matchesCaptain", () => {
  it("widens the slot by 3 hours each side", () => {
    expect(nearWindow(slot)).toEqual({
      from: at("2026-11-08T15:00:00Z"),
      to: at("2026-11-09T03:00:00Z"),
    });
  });

  it("matches every word against the name and email, ignoring case and accents", () => {
    const c = { name: "José Núñez", email: "jose@kos.test" };
    expect(matchesCaptain(c, "")).toBe(true);
    expect(matchesCaptain(c, "  nunez ")).toBe(true);
    expect(matchesCaptain(c, "JOSE kos.test")).toBe(true);
    expect(matchesCaptain(c, "jose ortiz")).toBe(false);
  });
});
