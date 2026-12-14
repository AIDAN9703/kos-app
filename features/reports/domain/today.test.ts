import { describe, expect, it } from "vitest";
import { departureDays, nextDepartureLabel, readinessChips, type DepartureFacts } from "./today";

const NY = "America/New_York";
const CHI = "America/Chicago";
/** Thu Nov 5, 2026, 12:00 PM in Miami (EST). */
const NOW = new Date("2026-11-05T17:00:00Z");
const DAYS = 7;

function departure(over: Partial<DepartureFacts> = {}): DepartureFacts {
  return {
    tripBoatId: "tb1",
    tripId: "t1",
    tripRef: "KOS-1050",
    stage: "RESERVED",
    boatName: "Bluefin",
    // Fri Nov 6, 6:00 PM EST.
    startsAt: new Date("2026-11-06T23:00:00Z"),
    timezone: NY,
    guestCount: 6,
    customerName: "Lena Novak",
    ownerIsHouse: true,
    ownerOk: true,
    captainName: "Luis",
    balanceCents: 0,
    overdue: false,
    ...over,
  };
}

describe("readinessChips", () => {
  it("reads ready in words", () => {
    expect(readinessChips(departure(), NOW)).toEqual([
      { label: "KOS fleet", missing: false },
      { label: "Capt. Luis", missing: false },
      { label: "Paid", missing: false },
    ]);
    expect(readinessChips(departure({ ownerIsHouse: false }), NOW)[0]).toEqual({
      label: "Owner OK",
      missing: false,
    });
  });

  it("marks what's missing", () => {
    expect(
      readinessChips(
        departure({
          ownerIsHouse: false,
          ownerOk: false,
          captainName: null,
          balanceCents: 180422,
          overdue: true,
        }),
        NOW
      )
    ).toEqual([
      { label: "Waiting on owner", missing: true },
      { label: "No captain", missing: true },
      { label: "$1,804 overdue", missing: true },
    ]);
    expect(readinessChips(departure({ ownerOk: false }), NOW)[0]).toEqual({
      label: "KOS fleet, no OK",
      missing: true,
    });
  });

  it("reads a booked KOS fleet boat without its OK as missing however far off, until it leaves", () => {
    // Mon Nov 9: days away, still the team's to call (B33).
    const later = departure({ ownerOk: false, startsAt: new Date("2026-11-09T15:00:00Z") });
    expect(readinessChips(later, NOW)[0]).toEqual({ label: "KOS fleet, no OK", missing: true });
    // Already left: nothing to ask.
    const left = departure({ ownerOk: false, startsAt: new Date("2026-11-05T14:00:00Z") });
    expect(readinessChips(left, NOW)[0]).toEqual({ label: "KOS fleet", missing: false });
    // An owner's boat without its OK is always amber.
    expect(readinessChips({ ...later, ownerIsHouse: false }, NOW)[0]).toEqual({
      label: "Waiting on owner",
      missing: true,
    });
  });

  it("a balance not yet due isn't missing", () => {
    expect(readinessChips(departure({ balanceCents: 50050 }), NOW)[2]).toEqual({
      label: "$501 due",
      missing: false,
    });
  });

  it("money not worked out yet never reads as paid", () => {
    expect(readinessChips(departure({ balanceCents: null }), NOW)[2]).toEqual({
      label: "Not calculated yet",
      missing: false,
    });
  });
});

describe("departureDays", () => {
  it("groups boats by the day they sail where they sail, soonest first", () => {
    const days = departureDays(
      [
        departure({
          tripBoatId: "b",
          startsAt: new Date("2026-11-07T21:30:00Z"),
          boatName: "Bellini",
        }),
        departure({
          tripBoatId: "a",
          startsAt: new Date("2026-11-07T15:00:00Z"),
          boatName: "Kismet",
        }),
        departure(),
      ],
      NOW,
      DAYS
    );
    expect(
      days.map((d) => [d.date, d.label, d.rows.map((r) => `${r.time} ${r.boatName}`)])
    ).toEqual([
      ["2026-11-06", "Fri, Nov 6", ["6:00 PM Bluefin"]],
      ["2026-11-07", "Sat, Nov 7", ["10:00 AM Kismet", "4:30 PM Bellini"]],
    ]);
    expect(days[0].rows[0]).toMatchObject({
      guests: "6 guests",
      tripRef: "KOS-1050",
      customerName: "Lena Novak",
    });
  });

  it("keeps today through the sixth day after, in each trip's zone", () => {
    const rows = [
      // Earlier today in Chicago: still today's.
      departure({ tripBoatId: "today", timezone: CHI, startsAt: new Date("2026-11-05T14:00:00Z") }),
      // Yesterday.
      departure({ tripBoatId: "past", startsAt: new Date("2026-11-04T15:00:00Z") }),
      // Wed Nov 11, the sixth day after: in.
      departure({ tripBoatId: "last", startsAt: new Date("2026-11-11T15:00:00Z") }),
      // Thu Nov 12: out.
      departure({ tripBoatId: "out", startsAt: new Date("2026-11-12T15:00:00Z") }),
    ];
    const ids = departureDays(rows, NOW, DAYS).flatMap((d) => d.rows.map((r) => r.tripBoatId));
    expect(ids).toEqual(["today", "last"]);
  });

  it("names the next boat to leave", () => {
    expect(nextDepartureLabel([departure()], NOW)).toBe("Fri 6:00 PM");
    expect(
      nextDepartureLabel([departure({ startsAt: new Date("2026-11-05T14:00:00Z") })], NOW)
    ).toBeNull();
    expect(departureDays([], NOW, DAYS)).toEqual([]);
  });
});
