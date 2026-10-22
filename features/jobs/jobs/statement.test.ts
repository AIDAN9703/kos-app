import { describe, expect, it } from "vitest";
import { dedupeKeys, recipientKey } from "./dedupe-keys";
import { awaitingPayDecision, buildStatement, onStatement } from "./statement";

const NY = "America/New_York";

describe("onStatement", () => {
  const removed = new Date("2026-10-05T00:00:00Z");

  it("lists booked boats still on the trip", () => {
    for (const stage of ["RESERVED", "CONFIRMED", "COMPLETED"] as const) {
      expect(onStatement({ stage, removedAt: null, ownerPayCents: null })).toBe(true);
    }
  });

  it("lists cancelled or dropped boats only when staff kept owner pay", () => {
    expect(onStatement({ stage: "CANCELLED", removedAt: null, ownerPayCents: 20_000 })).toBe(true);
    expect(onStatement({ stage: "CANCELLED", removedAt: null, ownerPayCents: 0 })).toBe(false);
    expect(onStatement({ stage: "CANCELLED", removedAt: null, ownerPayCents: null })).toBe(false);
    expect(onStatement({ stage: "COMPLETED", removedAt: removed, ownerPayCents: 5_000 })).toBe(
      true
    );
    expect(onStatement({ stage: "COMPLETED", removedAt: removed, ownerPayCents: null })).toBe(
      false
    );
  });

  it("never lists trips that were never booked", () => {
    for (const stage of ["REQUESTED", "QUOTED", "LOST"] as const) {
      expect(onStatement({ stage, removedAt: null, ownerPayCents: 10_000 })).toBe(false);
    }
  });
});

describe("awaitingPayDecision", () => {
  it("holds back pay staff still have to decide (rules 9.3, 7.5)", () => {
    for (const hold of [
      "CANCELLED_AWAITING_DECISION",
      "DROPPED_AWAITING_DECISION",
      "REFUNDED_BEFORE_TRIP",
    ] as const) {
      expect(awaitingPayDecision(hold)).toBe(true);
    }
  });

  it("keeps pay that is decided, even when something else holds it", () => {
    expect(awaitingPayDecision(null)).toBe(false);
    expect(awaitingPayDecision("DISPUTE_OPEN")).toBe(false);
    expect(awaitingPayDecision("NOT_BOOKED")).toBe(false);
  });
});

describe("buildStatement", () => {
  it("lists the month's trips and payouts and sums them", () => {
    const statement = buildStatement({
      ownerName: "Jane Smith",
      month: "2026-10",
      trips: [
        {
          tripRef: "KOS-1043",
          boatName: "Sea Ray",
          startsAt: new Date("2026-10-20T14:00:00Z"),
          timezone: NY,
          ownerPayCents: 80_000,
          owedNowCents: 50_000,
        },
        {
          tripRef: "KOS-1042",
          boatName: "Azimut",
          // 23:00 EDT on Oct 3 is 03:00Z on Oct 4: listed under its local date.
          startsAt: new Date("2026-10-04T03:00:00Z"),
          timezone: NY,
          ownerPayCents: 120_000,
          owedNowCents: 0, // more went out than is owed now
        },
        {
          tripRef: "KOS-1044",
          boatName: "Sea Ray",
          startsAt: new Date("2026-10-25T14:00:00Z"),
          timezone: NY,
          ownerPayCents: 0,
          owedNowCents: 0,
        },
      ],
      payouts: [
        {
          tripRef: "KOS-1042",
          boatName: "Azimut",
          tripStartsAt: new Date("2026-10-04T03:00:00Z"),
          timezone: NY,
          amountCents: 130_000,
          reversedCents: 10_000,
          paidAt: new Date("2026-10-05T15:00:00Z"),
        },
        {
          tripRef: "KOS-1040",
          boatName: "Azimut",
          tripStartsAt: new Date("2026-09-20T14:00:00Z"),
          timezone: NY,
          amountCents: -25_000, // a voided Zelle payout
          reversedCents: 0,
          paidAt: new Date("2026-10-02T15:00:00Z"),
        },
      ],
    });

    expect(statement).toEqual({
      ownerName: "Jane Smith",
      month: "2026-10",
      trips: [
        { tripRef: "KOS-1042", boatName: "Azimut", tripDate: "2026-10-03", amountCents: 120_000 },
        { tripRef: "KOS-1043", boatName: "Sea Ray", tripDate: "2026-10-20", amountCents: 80_000 },
        { tripRef: "KOS-1044", boatName: "Sea Ray", tripDate: "2026-10-25", amountCents: 0 },
      ],
      ownerPayCents: 200_000,
      paidCents: 95_000,
      owedCents: 50_000,
      payouts: [
        { tripRef: "KOS-1040", boatName: "Azimut", tripDate: "2026-09-20", amountCents: -25_000 },
        { tripRef: "KOS-1042", boatName: "Azimut", tripDate: "2026-10-03", amountCents: 120_000 },
      ],
    });
  });

  it("is all zeros for an owner with nothing that month", () => {
    const s = buildStatement({ ownerName: "X", month: "2026-10", trips: [], payouts: [] });
    expect([s.ownerPayCents, s.paidCents, s.owedCents, s.trips.length, s.payouts.length]).toEqual([
      0, 0, 0, 0, 0,
    ]);
  });
});

describe("dedupe keys", () => {
  it("are the keys in ARCHITECTURE section 7", () => {
    const start = new Date("2026-10-24T14:00:00Z");
    expect(dedupeKeys.notConfirmed("t1", start)).toBe(
      "team:not_confirmed:t1:2026-10-24T14:00:00.000Z"
    );
    expect(dedupeKeys.tripDetails("tb1", start)).toBe("trip_details:tb1:2026-10-24T14:00:00.000Z");
    expect(dedupeKeys.balanceReminder("t1", "2026-11-10")).toBe("balance_reminder:t1:2026-11-10");
    expect(dedupeKeys.balanceDue("t1", "2026-11-10")).toBe("balance_due:t1:2026-11-10");
    expect(dedupeKeys.overdue("t1", "2026-11-10")).toBe("team:overdue:t1:2026-11-10");
    expect(dedupeKeys.thankYou("t1")).toBe("thank_you:t1");
    expect(dedupeKeys.insurance("b1", "2026-11-01", "owner")).toBe("insurance:b1:2026-11-01:owner");
    expect(dedupeKeys.ownerStatement("o1", "2026-10")).toBe("owner_statement:o1:2026-10");
  });

  it("add :to:<address> for each recipient, however many there are", () => {
    // A second owner joining never changes the first one's key, so nobody is mailed twice.
    expect(recipientKey("k", "a@x.com")).toBe("k:to:a@x.com");
    expect(recipientKey(dedupeKeys.ownerStatement("o1", "2026-10"), "a@x.com")).toBe(
      "owner_statement:o1:2026-10:to:a@x.com"
    );
  });
});
