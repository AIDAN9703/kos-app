import { describe, expect, it } from "vitest";
import {
  departureDays,
  nextDepartureLabel,
  readinessChips,
  underway,
  type DepartureFacts,
} from "./today";

const NY = "America/New_York";
const CHI = "America/Chicago";
/** Thu Nov 5, 2026, 12:00 PM in Miami (EST). */
const NOW = new Date("2026-11-05T17:00:00Z");
const DAYS = 7;
const HOUR = 3_600_000;
const AMOUNTS = { amounts: true };
const NO_AMOUNTS = { amounts: false };

/** A boat leaving; it's out four hours unless `endsAt` says otherwise. */
function departure(over: Partial<DepartureFacts> = {}): DepartureFacts {
  // Fri Nov 6, 6:00 PM EST.
  const startsAt = over.startsAt ?? new Date("2026-11-06T23:00:00Z");
  return {
    tripBoatId: "tb1",
    tripId: "t1",
    tripRef: "KOS-1050",
    stage: "RESERVED",
    boatName: "Bluefin",
    boatImage: null,
    startsAt,
    endsAt: new Date(startsAt.getTime() + 4 * HOUR),
    pickupLocation: null,
    timezone: NY,
    guestCount: 6,
    customerName: "Lena Novak",
    ownerIsHouse: true,
    ownerOk: true,
    captainName: "Luis",
    balanceCents: 0,
    overdue: false,
    clearing: false,
    ...over,
  };
}

describe("readinessChips", () => {
  it("reads ready in words, each chip saying what it is about", () => {
    expect(readinessChips(departure(), NOW, AMOUNTS)).toEqual([
      { kind: "owner", label: "KOS fleet", missing: false },
      { kind: "captain", label: "Capt. Luis", missing: false },
      { kind: "money", label: "Paid", missing: false },
    ]);
    expect(readinessChips(departure({ ownerIsHouse: false }), NOW, AMOUNTS)[0]).toEqual({
      kind: "owner",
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
        NOW,
        AMOUNTS
      )
    ).toEqual([
      { kind: "owner", label: "Waiting on owner", missing: true },
      { kind: "captain", label: "No captain", missing: true },
      { kind: "money", label: "$1,804 overdue", missing: true },
    ]);
    expect(readinessChips(departure({ ownerOk: false }), NOW, AMOUNTS)[0]).toEqual({
      kind: "owner",
      label: "KOS fleet, no OK",
      missing: true,
    });
  });

  it("reads a booked KOS fleet boat without its OK as missing however far off, until it leaves", () => {
    // Mon Nov 9: days away, still the team's to call (B33).
    const later = departure({ ownerOk: false, startsAt: new Date("2026-11-09T15:00:00Z") });
    expect(readinessChips(later, NOW, AMOUNTS)[0]).toEqual({
      kind: "owner",
      label: "KOS fleet, no OK",
      missing: true,
    });
    // Already left: nothing to ask.
    const left = departure({ ownerOk: false, startsAt: new Date("2026-11-05T14:00:00Z") });
    expect(readinessChips(left, NOW, AMOUNTS)[0]).toEqual({
      kind: "owner",
      label: "KOS fleet",
      missing: false,
    });
    // An owner's boat without its OK is always amber.
    expect(readinessChips({ ...later, ownerIsHouse: false }, NOW, AMOUNTS)[0]).toEqual({
      kind: "owner",
      label: "Waiting on owner",
      missing: true,
    });
  });

  it("a balance not yet due isn't missing", () => {
    expect(readinessChips(departure({ balanceCents: 50050 }), NOW, AMOUNTS)[2]).toEqual({
      kind: "money",
      label: "$501 due",
      missing: false,
    });
  });

  it("a balance a bank payment covers reads Payment clearing, not due, with or without amounts", () => {
    const clearing = departure({ balanceCents: 104000, clearing: true });
    for (const amounts of [AMOUNTS, NO_AMOUNTS]) {
      expect(readinessChips(clearing, NOW, amounts)[2]).toEqual({
        kind: "money",
        label: "Payment clearing",
        missing: false,
      });
    }
    // Never amber, whatever the due date says: there is nothing to chase.
    expect(readinessChips({ ...clearing, overdue: true }, NOW, AMOUNTS)[2].missing).toBe(false);
  });

  it("a paid trip, or one not worked out, reads the same whatever is clearing", () => {
    const money = (over: Partial<DepartureFacts>) =>
      readinessChips(departure({ clearing: true, ...over }), NOW, AMOUNTS)[2].label;
    expect(money({ balanceCents: 0 })).toBe("Paid");
    expect(money({ balanceCents: null })).toBe("Not calculated yet");
  });

  it("money not worked out yet never reads as paid", () => {
    expect(readinessChips(departure({ balanceCents: null }), NOW, AMOUNTS)[2]).toEqual({
      kind: "money",
      label: "Not calculated yet",
      missing: false,
    });
  });

  it("without amounts says the money in words, never a figure, and keeps what's missing", () => {
    const money = (over: Partial<DepartureFacts>) =>
      readinessChips(departure(over), NOW, NO_AMOUNTS)[2];
    expect(money({ balanceCents: 0 })).toEqual({ kind: "money", label: "Paid", missing: false });
    expect(money({ balanceCents: -500 })).toEqual({ kind: "money", label: "Paid", missing: false });
    expect(money({ balanceCents: 50050 })).toEqual({
      kind: "money",
      label: "Balance due",
      missing: false,
    });
    expect(money({ balanceCents: 180422, overdue: true })).toEqual({
      kind: "money",
      label: "Balance overdue",
      missing: true,
    });
    expect(money({ balanceCents: null })).toEqual({
      kind: "money",
      label: "Not calculated yet",
      missing: false,
    });
    // No chip of any row says an amount.
    for (const over of [{ balanceCents: 123456 }, { balanceCents: 99, overdue: true }]) {
      const labels = readinessChips(departure(over), NOW, NO_AMOUNTS).map((c) => c.label);
      expect(labels.join(" ")).not.toMatch(/\$|\d{2,}/);
    }
  });

  it("the owner and captain chips read the same with or without amounts", () => {
    const facts = departure({ ownerIsHouse: false, ownerOk: false, captainName: null });
    expect(readinessChips(facts, NOW, NO_AMOUNTS).slice(0, 2)).toEqual(
      readinessChips(facts, NOW, AMOUNTS).slice(0, 2)
    );
  });
});

describe("underway", () => {
  const start = new Date("2026-11-05T15:00:00Z");
  const end = new Date("2026-11-05T19:00:00Z");

  it("is out from the minute it leaves until the minute it's back", () => {
    expect(underway(start, end, new Date(start.getTime() - 1))).toBe(false);
    expect(underway(start, end, start)).toBe(true);
    expect(underway(start, end, new Date(end.getTime() - 1))).toBe(true);
    expect(underway(start, end, end)).toBe(false);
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
      DAYS,
      AMOUNTS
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
      timeRange: "6:00 PM–10:00 PM",
      image: null,
      pickup: null,
      underway: false,
    });
  });

  it("carries the photo, the pickup and the time out, a trip into the next day naming it", () => {
    const [day] = departureDays(
      [
        departure({
          boatImage: "https://example.com/bluefin.jpg",
          pickupLocation: "Bayside Marina",
          // Fri 9:00 PM to Sat 2:00 AM.
          startsAt: new Date("2026-11-07T02:00:00Z"),
          endsAt: new Date("2026-11-07T07:00:00Z"),
        }),
      ],
      NOW,
      DAYS,
      AMOUNTS
    );
    expect(day.rows[0]).toMatchObject({
      image: "https://example.com/bluefin.jpg",
      pickup: "Bayside Marina",
      timeRange: "9:00 PM–Sat 2:00 AM",
    });
  });

  it("marks a boat underway only today, while it's out", () => {
    const out = departure({
      tripBoatId: "out",
      startsAt: new Date("2026-11-05T15:00:00Z"),
      endsAt: new Date("2026-11-05T19:00:00Z"),
    });
    const later = departure({ tripBoatId: "later", startsAt: new Date("2026-11-05T20:00:00Z") });
    const back = departure({
      tripBoatId: "back",
      startsAt: new Date("2026-11-05T13:00:00Z"),
      endsAt: new Date("2026-11-05T16:00:00Z"),
    });
    const rows = departureDays([out, later, back], NOW, DAYS, AMOUNTS)[0].rows;
    expect(rows.map((r) => [r.tripBoatId, r.underway])).toEqual([
      ["back", false],
      ["out", true],
      ["later", false],
    ]);
  });

  it("passes the amounts choice to every chip", () => {
    const rows = [departure({ balanceCents: 75000, overdue: true })];
    const chip = (amounts: boolean) =>
      departureDays(rows, NOW, DAYS, { amounts })[0].rows[0].chips[2].label;
    expect(chip(true)).toBe("$750 overdue");
    expect(chip(false)).toBe("Balance overdue");
  });

  it("carries a clearing balance to the row's money chip", () => {
    const [day] = departureDays(
      [departure({ balanceCents: 104000, clearing: true })],
      NOW,
      DAYS,
      AMOUNTS
    );
    expect(day.rows[0].chips[2]).toEqual({
      kind: "money",
      label: "Payment clearing",
      missing: false,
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
    const ids = departureDays(rows, NOW, DAYS, AMOUNTS).flatMap((d) =>
      d.rows.map((r) => r.tripBoatId)
    );
    expect(ids).toEqual(["today", "last"]);
  });

  it("names the zone of a boat whose clock isn't the team's, so rows by the moment read in order", () => {
    const miami = departure({
      tripBoatId: "miami",
      startsAt: new Date("2026-11-06T15:30:00Z"),
    });
    const chicago = departure({
      tripBoatId: "chicago",
      timezone: CHI,
      startsAt: new Date("2026-11-06T16:00:00Z"),
    });
    const [day] = departureDays([chicago, miami], NOW, DAYS, AMOUNTS);
    expect(day.rows.map((r) => [r.time, r.timeRange])).toEqual([
      ["10:30 AM", "10:30 AM–2:30 PM"],
      ["10:00 AM CST", "10:00 AM–2:00 PM CST"],
    ]);
    expect(nextDepartureLabel([chicago], NOW)).toBe("Fri 10:00 AM CST");
  });

  it("names the next boat to leave", () => {
    expect(nextDepartureLabel([departure()], NOW)).toBe("Fri 6:00 PM");
    // The soonest of several, in its own zone.
    const sooner = departure({ tripBoatId: "s", startsAt: new Date("2026-11-06T15:00:00Z") });
    expect(nextDepartureLabel([departure(), sooner], NOW)).toBe("Fri 10:00 AM");
    expect(
      nextDepartureLabel([departure({ startsAt: new Date("2026-11-05T14:00:00Z") })], NOW)
    ).toBeNull();
    expect(departureDays([], NOW, DAYS, AMOUNTS)).toEqual([]);
  });
});
