import { describe, expect, it } from "vitest";
import { bankPartCents, standingRelease, toReleaseCents, type ReleaseLineFacts } from "./release";

const RELEASED = new Date("2026-11-08T14:00:00Z");

describe("standingRelease (B37)", () => {
  it("stands while the pay hasn't changed since", () => {
    expect(standingRelease({ ownerPayReleasedAt: null, ownerPaySetAt: null })).toBeNull();
    expect(
      standingRelease({
        ownerPayReleasedAt: RELEASED,
        ownerPaySetAt: new Date("2026-11-01T00:00:00Z"),
      })
    ).toEqual(RELEASED);
    expect(standingRelease({ ownerPayReleasedAt: RELEASED, ownerPaySetAt: RELEASED })).toEqual(
      RELEASED
    );
  });

  it("falls away once owner pay is decided again after it", () => {
    expect(
      standingRelease({
        ownerPayReleasedAt: RELEASED,
        ownerPaySetAt: new Date("2026-11-08T14:00:01Z"),
      })
    ).toBeNull();
  });
});

describe("toReleaseCents", () => {
  const due: ReleaseLineFacts = {
    payable: true,
    autoPaid: true,
    isHouse: false,
    hold: null,
    releasedAt: null,
    position: { unpaidCents: 48_000, heldCents: 0 },
  };

  it("is what isn't in their bank yet, for direct deposit over and not released", () => {
    expect(toReleaseCents(due)).toBe(48_000);
  });

  it("is nothing once released, for Zelle, before the trip is over, under a hold or for KOS fleet", () => {
    expect(toReleaseCents({ ...due, releasedAt: RELEASED })).toBe(0);
    expect(toReleaseCents({ ...due, autoPaid: false })).toBe(0);
    expect(toReleaseCents({ ...due, payable: false })).toBe(0);
    expect(toReleaseCents({ ...due, hold: "DISPUTE_OPEN" })).toBe(0);
    expect(toReleaseCents({ ...due, isHouse: true })).toBe(0);
    expect(toReleaseCents({ ...due, position: { unpaidCents: -100, heldCents: 0 } })).toBe(0);
  });

  it("is what's held in their Stripe balance when they're paid by Zelle", () => {
    // A card payment split into their Stripe before they chose Zelle: that part goes to their bank.
    const zelle = { ...due, autoPaid: false, position: { unpaidCents: 48_000, heldCents: 30_000 } };
    expect(bankPartCents(zelle)).toBe(30_000);
    expect(toReleaseCents(zelle)).toBe(30_000);
    expect(toReleaseCents({ ...zelle, releasedAt: RELEASED })).toBe(0);
    // Never more than they're still owed.
    expect(bankPartCents({ ...zelle, position: { unpaidCents: 20_000, heldCents: 30_000 } })).toBe(
      20_000
    );
    expect(bankPartCents(due)).toBe(48_000);
  });
});
