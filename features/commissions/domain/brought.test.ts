import { describe, expect, it } from "vitest";
import { broughtCommission, commissionPayableOn } from "./brought";

const TZ = "America/New_York";
// KOS-1042: Sat Nov 7 2026, 10:00 AM–2:00 PM EST.
const kismet = { endsAt: new Date("2026-11-07T19:00:00Z"), removedAt: null };

describe("commissionPayableOn", () => {
  it("is the local day after the trip, like owner pay (Sun Nov 8, 8.1)", () => {
    expect(commissionPayableOn([kismet], TZ)).toBe("2026-11-08");
  });

  it("waits for the last boat still on the trip", () => {
    const later = { endsAt: new Date("2026-11-08T03:30:00Z"), removedAt: null }; // 10:30 PM Sat
    const dropped = { endsAt: new Date("2026-11-10T19:00:00Z"), removedAt: new Date("2026-11-01T12:00:00Z") };
    expect(commissionPayableOn([kismet, later, dropped], TZ)).toBe("2026-11-08");
    const pastMidnight = { endsAt: new Date("2026-11-08T05:30:00Z"), removedAt: null }; // 12:30 AM Sun
    expect(commissionPayableOn([kismet, pastMidnight], TZ)).toBe("2026-11-09");
  });

  it("is null with no boat on the trip", () => {
    expect(commissionPayableOn([], TZ)).toBeNull();
    expect(commissionPayableOn([{ ...kismet, removedAt: new Date() }], TZ)).toBeNull();
  });
});

describe("broughtCommission", () => {
  it("names the broker with their rate and the day it's payable (Coastline Concierge at 20%)", () => {
    expect(
      broughtCommission({
        broker: { name: "Coastline Concierge", isTeam: false, defaultCommissionBps: 2000 },
        boats: [kismet],
        timezone: TZ,
      })
    ).toEqual({ name: "Coastline Concierge", isTeam: false, rateBps: 2000, payableOn: "2026-11-08" });
  });

  it("keeps a broker with no rate, and is null when KOS brought it", () => {
    expect(
      broughtCommission({
        broker: { name: "Jane", isTeam: true, defaultCommissionBps: null },
        boats: [kismet],
        timezone: TZ,
      })
    ).toMatchObject({ rateBps: null, isTeam: true });
    expect(broughtCommission({ broker: null, boats: [kismet], timezone: TZ })).toBeNull();
  });
});
