import { describe, expect, it } from "vitest";
import { commissionSteps, type SyncFacts, type SyncRow } from "./commission-sync";

const NY = "America/New_York";
const now = new Date("2026-11-07T21:00:00Z"); // Sat Nov 7, 4:00 PM EST
const kismet = {
  startsAt: new Date("2026-11-07T15:00:00Z"),
  endsAt: new Date("2026-11-07T19:00:00Z"),
  removedAt: null,
};

/** The trip's bases: what KOS keeps varies, the trip price stays $3,000. */
const keeps = (kosKeepsCents: number) => ({ kosKeepsCents, tripPriceCents: 300_000 });

const facts = (f: Partial<SyncFacts> = {}): SyncFacts => ({
  stage: "RESERVED",
  broker: { brokerId: "coast", rateBps: 2000 },
  rows: [],
  bases: keeps(48_808),
  boats: [kismet],
  timezone: NY,
  now,
  ...f,
});

const row = (r: Partial<SyncRow> = {}): SyncRow => ({
  id: "c1",
  brokerId: "coast",
  status: "OWED",
  rateBps: 2000,
  // A row written before 0099: a share of KOS keeps.
  basis: "KOS_KEEPS",
  amountCents: 9_762,
  lockedAt: null,
  payableOn: null,
  ...r,
});

describe("commissionSteps", () => {
  it("writes the commission when the trip is booked, freezing the broker's rate of the trip price", () => {
    expect(commissionSteps(facts())).toEqual([
      {
        kind: "CREATE",
        brokerId: "coast",
        write: { rateBps: 2000, basis: "TRIP_PRICE", amountCents: 60_000, lockedAt: null, payableOn: null },
      },
    ]);
  });

  it("keeps the frozen rate when the broker's own rate changes, and moves the estimate with KOS keeps", () => {
    const steps = commissionSteps(
      facts({ broker: { brokerId: "coast", rateBps: 3000 }, rows: [row({ rateBps: 1500, amountCents: 7_321 })], bases: keeps(40_000) })
    );
    expect(steps).toEqual([
      {
        kind: "UPDATE",
        id: "c1",
        brokerId: "coast",
        write: { rateBps: 1500, basis: "KOS_KEEPS", amountCents: 6_000, lockedAt: null, payableOn: null },
        change: null,
      },
    ]);
  });

  it("keeps a row's basis: one from before 0099 stays a share of KOS keeps, a new one is of the trip price", () => {
    const [old] = commissionSteps(facts({ rows: [row()], bases: keeps(40_000) }));
    expect(old).toMatchObject({ kind: "UPDATE", write: { basis: "KOS_KEEPS", amountCents: 8_000 } });
    const priced = row({ basis: "TRIP_PRICE", amountCents: 60_000 });
    const [moved] = commissionSteps(facts({ rows: [priced], bases: { kosKeepsCents: 1, tripPriceCents: 250_000 } }));
    expect(moved).toMatchObject({ kind: "UPDATE", write: { basis: "TRIP_PRICE", amountCents: 50_000 } });
    // A cancelled row that comes back keeps its basis too.
    const [revived] = commissionSteps(facts({ rows: [row({ status: "CANCELLED", basis: "TRIP_PRICE" })] }));
    expect(revived).toMatchObject({ change: "REVIVED", write: { basis: "TRIP_PRICE", amountCents: 60_000 } });
  });

  it("does nothing when nothing moved", () => {
    expect(commissionSteps(facts({ rows: [row()] }))).toEqual([]);
  });

  it("locks it when the trip is Completed, payable the day after the trip", () => {
    const [step] = commissionSteps(facts({ stage: "COMPLETED", rows: [row()] }));
    expect(step).toMatchObject({
      kind: "UPDATE",
      change: "LOCKED",
      write: { amountCents: 9_762, lockedAt: now, payableOn: "2026-11-08" },
    });
  });

  it("never moves a locked Completed commission", () => {
    const done = row({ lockedAt: now, payableOn: "2026-11-08" });
    expect(commissionSteps(facts({ stage: "COMPLETED", rows: [done], bases: keeps(1) }))).toEqual([]);
  });

  it("locks a Cancelled trip's commission on what KOS kept, payable the day after the cancel", () => {
    const [step] = commissionSteps(facts({ stage: "CANCELLED", rows: [row()], bases: keeps(146_904) }));
    expect(step).toMatchObject({
      kind: "UPDATE",
      change: "LOCKED",
      write: { amountCents: 29_381, lockedAt: now, payableOn: "2026-11-08" },
    });
    // After the lock, a refund that succeeds later still moves it (until it's paid).
    const later = commissionSteps(
      facts({ stage: "CANCELLED", rows: [row({ amountCents: 29_381, lockedAt: now, payableOn: "2026-11-08" })], bases: keeps(100_000) })
    );
    expect(later).toEqual([
      expect.objectContaining({ kind: "UPDATE", change: null, write: expect.objectContaining({ amountCents: 20_000, payableOn: "2026-11-08" }) }),
    ]);
  });

  it("cancels it when the trip is Lost, and never touches a paid one", () => {
    expect(commissionSteps(facts({ stage: "LOST", rows: [row()] }))).toEqual([
      { kind: "CANCEL", id: "c1", brokerId: "coast", why: "LOST" },
    ]);
    expect(commissionSteps(facts({ stage: "LOST", rows: [row({ status: "PAID" })] }))).toEqual([]);
  });

  it("writes nothing before the trip is booked", () => {
    expect(commissionSteps(facts({ stage: "QUOTED" }))).toEqual([]);
    expect(commissionSteps(facts({ stage: "QUOTED", rows: [row()] }))).toEqual([
      { kind: "CANCEL", id: "c1", brokerId: "coast", why: "NOT_BOOKED" },
    ]);
  });

  it("moves it to the new broker when the trip is reassigned, at their own rate", () => {
    const steps = commissionSteps(facts({ broker: { brokerId: "ana", rateBps: 1000 }, rows: [row()] }));
    expect(steps).toEqual([
      { kind: "CANCEL", id: "c1", brokerId: "coast", why: "BROKER_CHANGED" },
      { kind: "CREATE", brokerId: "ana", write: { rateBps: 1000, basis: "TRIP_PRICE", amountCents: 30_000, lockedAt: null, payableOn: null } },
    ]);
    // Back to KOS itself: only the cancel.
    expect(commissionSteps(facts({ broker: null, rows: [row()] }))).toEqual([
      { kind: "CANCEL", id: "c1", brokerId: "coast", why: "BROKER_CHANGED" },
    ]);
  });

  it("writes nothing new when another broker was already paid for the trip", () => {
    const steps = commissionSteps(facts({ broker: { brokerId: "ana", rateBps: 1000 }, rows: [row({ status: "PAID" })] }));
    expect(steps).toEqual([]);
  });

  it("brings a cancelled row back at the rate frozen on it, and unlocks a reopened trip", () => {
    const [revived] = commissionSteps(
      facts({ broker: { brokerId: "coast", rateBps: 2500 }, rows: [row({ status: "CANCELLED", rateBps: 2000 })] })
    );
    expect(revived).toMatchObject({ kind: "UPDATE", change: "REVIVED", write: { rateBps: 2000, amountCents: 9_762 } });
    // A cancelled fixed amount has no rate to keep: the broker's rate now.
    const [noRate] = commissionSteps(
      facts({ broker: { brokerId: "coast", rateBps: 2500 }, rows: [row({ status: "CANCELLED", rateBps: null })] })
    );
    expect(noRate).toMatchObject({ kind: "UPDATE", change: "REVIVED", write: { rateBps: 2500, amountCents: 12_202 } });
    const [reopened] = commissionSteps(facts({ rows: [row({ lockedAt: now, payableOn: "2026-11-08" })] }));
    expect(reopened).toMatchObject({ kind: "UPDATE", change: "UNLOCKED", write: { lockedAt: null, payableOn: null } });
  });

  it("writes no row for a broker with no rate, and keeps a fixed amount as it is", () => {
    expect(commissionSteps(facts({ broker: { brokerId: "coast", rateBps: null } }))).toEqual([]);
    const [fixed] = commissionSteps(facts({ stage: "COMPLETED", rows: [row({ rateBps: null, amountCents: 4_200 })] }));
    expect(fixed).toMatchObject({ change: "LOCKED", write: { rateBps: null, amountCents: 4_200, payableOn: "2026-11-08" } });
  });

  it("never cancels another broker's fixed amount on a reassign, and writes nothing new while it's owed", () => {
    const agent = row({ brokerId: "agent", rateBps: null, amountCents: 5_000 });
    expect(commissionSteps(facts({ rows: [agent] }))).toEqual([]);
    expect(commissionSteps(facts({ broker: null, rows: [agent] }))).toEqual([]);
    // Once it's cancelled or gone, the assignee's own commission is written.
    expect(commissionSteps(facts({ rows: [{ ...agent, status: "CANCELLED" }] }))).toEqual([
      { kind: "CREATE", brokerId: "coast", write: { rateBps: 2000, basis: "TRIP_PRICE", amountCents: 60_000, lockedAt: null, payableOn: null } },
    ]);
  });

  it("settles another broker's fixed amount with the trip, whoever it's assigned to", () => {
    const agent = row({ brokerId: "agent", rateBps: null, amountCents: 5_000 });
    const locked = { kind: "UPDATE", id: "c1", brokerId: "agent", change: "LOCKED" };
    const cancelledAt = new Date("2026-11-03T15:00:00Z"); // Tue Nov 3, 10:00 AM EST
    for (const broker of [null, { brokerId: "coast", rateBps: 2000 }]) {
      // Completed: locked as it is, payable the day after the trip; nothing for the assignee.
      expect(commissionSteps(facts({ stage: "COMPLETED", broker, rows: [agent] }))).toEqual([
        { ...locked, write: { rateBps: null, basis: "KOS_KEEPS", amountCents: 5_000, lockedAt: now, payableOn: "2026-11-08" } },
      ]);
      // Cancelled: payable the day after the cancel.
      expect(commissionSteps(facts({ stage: "CANCELLED", broker, rows: [agent], now: cancelledAt }))).toEqual([
        { ...locked, write: { rateBps: null, basis: "KOS_KEEPS", amountCents: 5_000, lockedAt: cancelledAt, payableOn: "2026-11-04" } },
      ]);
      // Lost: a Lost trip pays none.
      expect(commissionSteps(facts({ stage: "LOST", broker, rows: [agent] }))).toEqual([
        { kind: "CANCEL", id: "c1", brokerId: "agent", why: "LOST" },
      ]);
      // Still to sail, not booked yet, or already locked: left as it is.
      for (const stage of ["QUOTED", "RESERVED", "CONFIRMED"] as const) {
        expect(commissionSteps(facts({ stage, broker, rows: [agent] }))).toEqual([]);
      }
      const done = { ...agent, lockedAt: now, payableOn: "2026-11-08" };
      expect(commissionSteps(facts({ stage: "COMPLETED", broker, rows: [done] }))).toEqual([]);
    }
  });
});
