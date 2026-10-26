import { describe, expect, it } from "vitest";
import {
  departureDays,
  moneyLine,
  moneyLines,
  nextDepartureLabel,
  readinessChips,
  signedCents,
  type DepartureFacts,
  type MoneyMoveFacts,
} from "./today";

const NY = "America/New_York";
const CHI = "America/Chicago";
/** Thu Nov 5, 2026, 12:00 PM in Miami (EST). */
const NOW = new Date("2026-11-05T17:00:00Z");
/** Needs you's window: a missing OK is late 48 hours before the start. */
const W = { now: NOW, notConfirmedAlertHours: 48 };
const DAYS = { days: 7, notConfirmedAlertHours: 48 };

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
    expect(readinessChips(departure(), W)).toEqual([
      { label: "KOS fleet", missing: false },
      { label: "Capt. Luis", missing: false },
      { label: "Paid", missing: false },
    ]);
    expect(readinessChips(departure({ ownerIsHouse: false }), W)[0]).toEqual({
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
        W
      )
    ).toEqual([
      { label: "Waiting on owner", missing: true },
      { label: "No captain", missing: true },
      { label: "$1,804 overdue", missing: true },
    ]);
    // Fri 6:00 PM is 30 hours away: inside Needs you's window.
    expect(readinessChips(departure({ ownerOk: false }), W)[0]).toEqual({
      label: "KOS fleet, no OK",
      missing: true,
    });
  });

  it("reads a KOS fleet boat without its OK plainly until Needs you asks for it", () => {
    // Mon Nov 9: outside the 48-hour window.
    const later = departure({ ownerOk: false, startsAt: new Date("2026-11-09T15:00:00Z") });
    expect(readinessChips(later, W)[0]).toEqual({ label: "KOS fleet", missing: false });
    // Already left: nothing to ask.
    const left = departure({ ownerOk: false, startsAt: new Date("2026-11-05T14:00:00Z") });
    expect(readinessChips(left, W)[0]).toEqual({ label: "KOS fleet", missing: false });
    // An owner's boat without its OK is always amber.
    expect(readinessChips({ ...later, ownerIsHouse: false }, W)[0]).toEqual({
      label: "Waiting on owner",
      missing: true,
    });
  });

  it("a balance not yet due isn't missing", () => {
    expect(readinessChips(departure({ balanceCents: 50050 }), W)[2]).toEqual({
      label: "$501 due",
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
      ["2026-11-06", "Fri Nov 6", ["6:00 PM Bluefin"]],
      ["2026-11-07", "Sat Nov 7", ["10:00 AM Kismet", "4:30 PM Bellini"]],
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

describe("Recent money", () => {
  const base = {
    at: new Date("2026-11-05T15:00:00Z"),
    timezone: NY,
    tripId: "t1",
    tripRef: "KOS-1053",
  };

  it("signs money in and out with a true minus", () => {
    expect(signedCents(214000)).toBe("+$2,140.00");
    expect(signedCents(-32000)).toBe("−$320.00");
  });

  it("says what each move was", () => {
    expect(
      moneyLine({
        ...base,
        kind: "payment",
        id: "p1",
        amountCents: 214000,
        option: "DEPOSIT",
        method: "CARD",
      })
    ).toEqual({
      id: "payment:p1",
      date: "Nov 5",
      label: "Deposit",
      detail: "KOS-1053 · card",
      amount: "+$2,140.00",
      incoming: true,
      tripId: "t1",
    });
    expect(
      moneyLine({
        ...base,
        kind: "payment",
        id: "p2",
        amountCents: 398000,
        option: null,
        method: "ZELLE",
      })
    ).toMatchObject({ label: "Payment", detail: "KOS-1053 · Zelle" });
    expect(
      moneyLine({
        ...base,
        kind: "refund",
        id: "r1",
        amountCents: 32000,
        correction: false,
        reason: "GOODWILL",
      })
    ).toMatchObject({
      label: "Refund",
      detail: "KOS-1053 · goodwill",
      amount: "−$320.00",
      incoming: false,
    });
    expect(
      moneyLine({
        ...base,
        kind: "payout",
        id: "o1",
        amountCents: 295000,
        method: "STRIPE",
        ownerName: "Palm Key Yachts",
        isVoid: false,
      })
    ).toMatchObject({
      label: "Direct deposit",
      detail: "Palm Key Yachts · KOS-1053",
      amount: "−$2,950.00",
    });
    expect(
      moneyLine({
        ...base,
        kind: "payout",
        id: "o2",
        amountCents: -160000,
        method: "ZELLE",
        ownerName: "Marco Ruiz",
        isVoid: true,
      })
    ).toMatchObject({ label: "Payout voided", amount: "+$1,600.00", incoming: true });
  });

  it("lists the newest first, up to the limit", () => {
    const moves: MoneyMoveFacts[] = [1, 3, 2].map((day) => ({
      ...base,
      kind: "payment",
      id: `p${day}`,
      at: new Date(`2026-11-0${day}T15:00:00Z`),
      amountCents: 100,
      option: "FULL",
      method: "CARD",
    }));
    expect(moneyLines(moves, 2).map((l) => [l.id, l.date])).toEqual([
      ["payment:p3", "Nov 3"],
      ["payment:p2", "Nov 2"],
    ]);
  });
});
