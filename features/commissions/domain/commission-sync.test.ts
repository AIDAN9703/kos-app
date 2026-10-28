import { describe, expect, it } from "vitest";
import { commissionSteps, type SyncFacts, type SyncRow } from "./commission-sync";

const NY = "America/New_York";
const now = new Date("2026-11-07T21:00:00Z"); // Sat Nov 7, 4:00 PM EST
const kismet = { endsAt: new Date("2026-11-07T19:00:00Z"), removedAt: null };

const facts = (f: Partial<SyncFacts> = {}): SyncFacts => ({
  stage: "RESERVED",
  broughtBy: { brokerId: "coast", rateBps: 2000 },
  rows: [],
  kosKeepsCents: 48_808,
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
  amountCents: 9_762,
  lockedAt: null,
  payableOn: null,
  ...r,
});

describe("commissionSteps", () => {
  it("writes the commission when the trip is booked, freezing the broker's rate", () => {
    expect(commissionSteps(facts())).toEqual([
      {
        kind: "CREATE",
        brokerId: "coast",
        write: { rateBps: 2000, amountCents: 9_762, lockedAt: null, payableOn: null },
      },
    ]);
  });

  it("keeps the frozen rate when the broker's own rate changes, and moves the estimate with KOS keeps", () => {
    const steps = commissionSteps(
      facts({ broughtBy: { brokerId: "coast", rateBps: 3000 }, rows: [row({ rateBps: 1500, amountCents: 7_321 })], kosKeepsCents: 40_000 })
    );
    expect(steps).toEqual([
      {
        kind: "UPDATE",
        id: "c1",
        brokerId: "coast",
        write: { rateBps: 1500, amountCents: 6_000, lockedAt: null, payableOn: null },
        change: null,
      },
    ]);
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
    expect(commissionSteps(facts({ stage: "COMPLETED", rows: [done], kosKeepsCents: 1 }))).toEqual([]);
  });

  it("locks a Cancelled trip's commission on what KOS kept, payable the day after the cancel", () => {
    const [step] = commissionSteps(facts({ stage: "CANCELLED", rows: [row()], kosKeepsCents: 146_904 }));
    expect(step).toMatchObject({
      kind: "UPDATE",
      change: "LOCKED",
      write: { amountCents: 29_381, lockedAt: now, payableOn: "2026-11-08" },
    });
    // After the lock, a refund that succeeds later still moves it (until it's paid).
    const later = commissionSteps(
      facts({ stage: "CANCELLED", rows: [row({ amountCents: 29_381, lockedAt: now, payableOn: "2026-11-08" })], kosKeepsCents: 100_000 })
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

  it("moves it to the new broker when Brought by changes, at their own rate", () => {
    const steps = commissionSteps(facts({ broughtBy: { brokerId: "ana", rateBps: 1000 }, rows: [row()] }));
    expect(steps).toEqual([
      { kind: "CANCEL", id: "c1", brokerId: "coast", why: "BROKER_CHANGED" },
      { kind: "CREATE", brokerId: "ana", write: { rateBps: 1000, amountCents: 4_881, lockedAt: null, payableOn: null } },
    ]);
    // Back to KOS itself: only the cancel.
    expect(commissionSteps(facts({ broughtBy: null, rows: [row()] }))).toEqual([
      { kind: "CANCEL", id: "c1", brokerId: "coast", why: "BROKER_CHANGED" },
    ]);
  });

  it("writes nothing new when another broker was already paid for bringing it", () => {
    const steps = commissionSteps(facts({ broughtBy: { brokerId: "ana", rateBps: 1000 }, rows: [row({ status: "PAID" })] }));
    expect(steps).toEqual([]);
  });

  it("brings a cancelled row back at the broker's rate now, and unlocks a reopened trip", () => {
    const [revived] = commissionSteps(
      facts({ broughtBy: { brokerId: "coast", rateBps: 2500 }, rows: [row({ status: "CANCELLED", rateBps: 2000 })] })
    );
    expect(revived).toMatchObject({ kind: "UPDATE", change: "REVIVED", write: { rateBps: 2500, amountCents: 12_202 } });
    const [reopened] = commissionSteps(facts({ rows: [row({ lockedAt: now, payableOn: "2026-11-08" })] }));
    expect(reopened).toMatchObject({ kind: "UPDATE", change: "UNLOCKED", write: { lockedAt: null, payableOn: null } });
  });

  it("writes no row for a broker with no rate, and keeps a fixed amount as it is", () => {
    expect(commissionSteps(facts({ broughtBy: { brokerId: "coast", rateBps: null } }))).toEqual([]);
    const [fixed] = commissionSteps(facts({ stage: "COMPLETED", rows: [row({ rateBps: null, amountCents: 4_200 })] }));
    expect(fixed).toMatchObject({ change: "LOCKED", write: { rateBps: null, amountCents: 4_200, payableOn: "2026-11-08" } });
  });
});
