import { describe, expect, it } from "vitest";
import { brokerCommission, commissionPayableOn } from "./brought";

const TZ = "America/New_York";
// KOS-1042: Sat Nov 7 2026, 10:00 AM–2:00 PM EST.
const kismet = {
  startsAt: new Date("2026-11-07T15:00:00Z"),
  endsAt: new Date("2026-11-07T19:00:00Z"),
  removedAt: null,
};

describe("commissionPayableOn", () => {
  it("is the local day after the trip, like owner pay (Sun Nov 8, 8.1)", () => {
    expect(commissionPayableOn([kismet], TZ)).toBe("2026-11-08");
  });

  it("waits for the last boat still on the trip", () => {
    const later = { ...kismet, endsAt: new Date("2026-11-08T03:30:00Z") }; // 10:30 PM Sat
    const dropped = {
      ...kismet,
      endsAt: new Date("2026-11-10T19:00:00Z"),
      removedAt: new Date("2026-11-01T12:00:00Z"),
    };
    expect(commissionPayableOn([kismet, later, dropped], TZ)).toBe("2026-11-08");
    const pastMidnight = { ...kismet, endsAt: new Date("2026-11-08T05:30:00Z") }; // 12:30 AM Sun
    expect(commissionPayableOn([kismet, pastMidnight], TZ)).toBe("2026-11-09");
  });

  it("is null with no boat on the trip", () => {
    expect(commissionPayableOn([], TZ)).toBeNull();
    expect(commissionPayableOn([{ ...kismet, removedAt: new Date() }], TZ)).toBeNull();
  });
});

describe("brokerCommission", () => {
  const coast = { id: "coast", name: "Coastline Concierge", defaultCommissionBps: 2000 };

  it("names the broker with their rate and the day it's payable (Coastline Concierge at 20%)", () => {
    expect(brokerCommission({ broker: coast, boats: [kismet], timezone: TZ })).toEqual({
      name: "Coastline Concierge",
      rateBps: 2000,
      basis: "TRIP_PRICE",
      payableOn: "2026-11-08",
    });
  });

  it("keeps a broker with no rate, and is null on KOS's own trip", () => {
    expect(
      brokerCommission({
        broker: { id: "jane", name: "Jane", defaultCommissionBps: null },
        boats: [kismet],
        timezone: TZ,
      })
    ).toMatchObject({ rateBps: null });
    expect(brokerCommission({ broker: null, boats: [kismet], timezone: TZ })).toBeNull();
  });

  it("names whose commission still stands when it isn't the assignee's: paid, or an old fixed amount", () => {
    const names = new Map([["agent", "Bay Agents"]]);
    const fixed = {
      brokerId: "agent",
      amountCents: 43_210,
      status: "OWED" as const,
      rateBps: null,
      payableOn: "2026-11-09",
    };
    const cancelled = { brokerId: "coast", amountCents: 9_762, status: "CANCELLED" as const, rateBps: 2000 };
    const commissions = [cancelled, fixed];
    for (const broker of [coast, null]) {
      expect(brokerCommission({ broker, commissions, names, boats: [kismet], timezone: TZ })).toEqual({
        name: "Bay Agents",
        rateBps: null,
        basis: "TRIP_PRICE",
        payableOn: "2026-11-09",
      });
    }
    // The assignee's own live row is theirs, whatever else is on the trip.
    // A row from before 0099 says it's a share of KOS keeps.
    const own = { brokerId: "coast", amountCents: 9_762, status: "OWED" as const, rateBps: 1500, basis: "KOS_KEEPS" as const };
    expect(
      brokerCommission({ broker: coast, commissions: [fixed, own], names, boats: [kismet], timezone: TZ })
    ).toEqual({ name: "Coastline Concierge", rateBps: 1500, basis: "KOS_KEEPS", payableOn: "2026-11-08" });
  });
});
