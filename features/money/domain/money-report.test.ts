import { describe, expect, it } from "vitest";
import { tripEconomics, type TripMoneyFacts } from "@/shared/money";
import {
  csvAmount,
  csvText,
  isFleetTrip,
  moneyReport,
  reportCsv,
  shiftMonth,
  tripFigures,
  type ReportTripFact,
} from "./money-report";

const STARTS = new Date("2026-11-07T15:00:00Z");
const ENDS = new Date("2026-11-07T19:00:00Z");

/** KOS-1042 (PORTALS 8.1): Kismet, $3,338.08 paid in full, $2,400 owner pay, $250 captain, $200 Seabob vendor. */
function facts(o: Partial<TripMoneyFacts> = {}): TripMoneyFacts {
  return {
    tripId: "t1042",
    stage: "COMPLETED",
    serviceFeeBps: 399,
    closedAt: null,
    lines: [
      { kind: "CHARTER", amountCents: 276_000, tripBoatId: "tb1", kosCostCents: null, refundId: null },
      { kind: "CLEANING", amountCents: 15_000, tripBoatId: "tb1", kosCostCents: null, refundId: null },
      { kind: "ADD_ON", amountCents: 30_000, tripBoatId: "tb1", kosCostCents: 20_000, refundId: null },
      { kind: "SERVICE_FEE", amountCents: 12_808, tripBoatId: null, kosCostCents: null, refundId: null },
    ],
    payments: [
      {
        id: "p1",
        amountCents: 166_904,
        state: "SUCCEEDED",
        method: "CARD",
        receivedAt: new Date("2026-10-19T18:00:00Z"),
        stripeFeeCents: 4_870,
      },
      {
        id: "p2",
        amountCents: 166_904,
        state: "SUCCEEDED",
        method: "ZELLE",
        receivedAt: new Date("2026-10-30T18:00:00Z"),
        stripeFeeCents: null,
      },
    ],
    refunds: [],
    disputes: [],
    boats: [
      {
        tripBoatId: "tb1",
        ownerAccountId: "bayview",
        ownerIsHouse: false,
        ownerPayCents: 240_000,
        ownerPaySetAt: new Date("2026-10-18T20:00:00Z"),
        captainCostCents: 25_000,
        startsAt: STARTS,
        endsAt: ENDS,
        removedAt: null,
      },
    ],
    costs: [],
    commissions: [],
    schedule: {
      depositBps: 5000,
      balanceDueDays: 7,
      balanceDueOn: null,
      firstStartLocalDate: "2026-11-07",
      payLater: false,
    },
    ...o,
  } as TripMoneyFacts;
}

function trip(o: Partial<ReportTripFact> & { tripId: string }): ReportTripFact {
  return {
    number: 1042,
    stage: "COMPLETED",
    regionId: "miami",
    timezone: "America/New_York",
    customerName: "Ben Carter",
    firstStartAt: STARTS,
    facts: facts(),
    boatNames: ["Kismet"],
    ...o,
  } as ReportTripFact;
}

const fleetFacts = () =>
  facts({ boats: facts().boats.map((b) => ({ ...b, ownerIsHouse: true, ownerAccountId: "kos" })) });

describe("tripFigures", () => {
  it("reads KOS-1042's lines as the money card does (PORTALS 8.1)", () => {
    const f = tripFigures(facts());
    expect(f).toMatchObject({
      trips: 1,
      guestPaysCents: 333_808,
      ownerShareCents: 240_000,
      costsCents: 45_000,
      taxCents: 0,
      kosKeepsCents: 48_808,
      commissionCents: 0,
      stripeFeesCents: 4_870,
      kosNetCents: 43_938,
    });
    // One rule: the figures are tripEconomics'.
    expect(f.kosKeepsCents).toBe(tripEconomics(facts()).kosKeepsCents);
  });

  it("counts what a cancelled trip kept, never a refund still to send", () => {
    const cancelled = facts({
      stage: "CANCELLED",
      refunds: [
        {
          id: "r1",
          paymentId: "p2",
          amountCents: 166_904,
          kind: "REFUND",
          status: "PENDING",
          refundedAt: null,
          createdAt: new Date("2026-11-02T15:00:00Z"),
        },
      ],
      boats: facts().boats.map((b) => ({ ...b, ownerPayCents: 0, captainCostCents: null })),
      lines: facts().lines.map((l) => ({ ...l, kosCostCents: null })),
    });
    expect(tripFigures(cancelled).guestPaysCents).toBe(166_904);
  });
});

describe("moneyReport", () => {
  it("splits owners' boats from the KOS fleet and adds up the total", () => {
    const report = moneyReport(
      "2026-11",
      [trip({ tripId: "a" }), trip({ tripId: "b", number: 1043, facts: fleetFacts() })],
      [{ id: "miami", name: "Miami" }]
    );
    expect(report.owners).toMatchObject({ trips: 1, ownerShareCents: 240_000, kosKeepsCents: 48_808 });
    expect(report.fleet).toMatchObject({ trips: 1, ownerShareCents: 0, kosKeepsCents: 288_808 });
    expect(report.total.kosKeepsCents).toBe(48_808 + 288_808);
    expect(report.total.trips).toBe(2);
    // One active region: no region split.
    expect(report.regions).toEqual([]);
    expect(report.trips.map((t) => [t.tripRef, t.fleet])).toEqual([
      ["KOS-1042", false],
      ["KOS-1043", true],
    ]);
  });

  it("splits by region only when more than one is active", () => {
    const report = moneyReport(
      "2026-11",
      [trip({ tripId: "a" }), trip({ tripId: "b", number: 1043, regionId: "connecticut" as never })],
      [
        { id: "miami", name: "Miami" },
        { id: "connecticut" as never, name: "Connecticut" },
      ]
    );
    expect(report.regions.map((r) => [r.name, r.figures.trips])).toEqual([
      ["Miami", 1],
      ["Connecticut", 1],
    ]);
  });

  it("treats a trip as KOS fleet only when every boat on it is KOS's", () => {
    expect(isFleetTrip(fleetFacts())).toBe(true);
    const mixed = facts({ boats: [...facts().boats, { ...fleetFacts().boats[0], tripBoatId: "tb2" }] });
    expect(isFleetTrip(mixed)).toBe(false);
  });
});

describe("the CSV", () => {
  it("writes amounts a spreadsheet reads", () => {
    expect(csvAmount(333_808)).toBe("3338.08");
    expect(csvAmount(-1_200)).toBe("-12.00");
    expect(csvAmount(5)).toBe("0.05");
  });

  it("quotes text with commas or quotes, and never lets a cell run as a formula", () => {
    expect(csvText("Kismet, Night Owl")).toBe('"Kismet, Night Owl"');
    expect(csvText('Ben "B" Carter')).toBe('"Ben ""B"" Carter"');
    expect(csvText("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvText("-1")).toBe("'-1");
  });

  it("has one line per trip in the KOS keeps and KOS net words, then the total", () => {
    const csv = reportCsv(moneyReport("2026-11", [trip({ tripId: "a" })], []));
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "Trip,Sails on,Stage,Guest,Boats,Owners' boats or KOS fleet,Region,Guest pays,Tax,Owner share,Captains and costs,KOS keeps,Commissions,Commission estimated,Stripe fees,KOS net"
    );
    expect(lines[1]).toBe(
      "KOS-1042,2026-11-07,Completed,Ben Carter,Kismet,Owners' boats,miami,3338.08,0.00,2400.00,450.00,488.08,0.00,No,48.70,439.38"
    );
    expect(lines[2]).toBe('"Total, 1 trip",,,,,,,3338.08,0.00,2400.00,450.00,488.08,0.00,No,48.70,439.38');
  });
});

describe("shiftMonth", () => {
  it("steps across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-10", 0)).toBe("2026-10");
  });
});
