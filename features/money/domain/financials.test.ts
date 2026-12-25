import { describe, expect, it } from "vitest";
import type { SailTotals, SailTripRow } from "../queries/finance.reads";
import {
  breakdownRows,
  brokerRows,
  companyEntryRows,
  expensesCents,
  financialsCsv,
  financialsFileName,
  financialStatement,
  instantsOf,
  onHandCents,
  periodRegions,
  slotKeys,
  slotTotals,
  sourceShares,
  statementLines,
} from "./financials";

const ZERO: SailTotals = {
  trips: 0,
  cancelledTrips: 0,
  bookedCents: 0,
  keptCents: 0,
  grossCents: 0,
  taxCents: 0,
  ownerPayCents: 0,
  captainCostCents: 0,
  addOnCostCents: 0,
  tripCostCents: 0,
  kosKeepsCents: 0,
  commissionCents: 0,
  commissionEstimated: false,
  stripeFeesCents: 0,
  kosNetCents: 0,
  paidCents: 0,
  balanceCents: 0,
};

/** KOS-1042's month (PORTALS 8.1): $3,338.08, $2,400 owner pay, $250 captain, $200 add-on vendor. */
const totals = (o: Partial<SailTotals> = {}): SailTotals => ({
  ...ZERO,
  trips: 1,
  bookedCents: 333_808,
  grossCents: 333_808,
  ownerPayCents: 240_000,
  captainCostCents: 25_000,
  addOnCostCents: 20_000,
  kosKeepsCents: 48_808,
  stripeFeesCents: 4_870,
  kosNetCents: 43_938,
  paidCents: 333_808,
  ...o,
});

const labels = (lines: { label: string }[]) => lines.map((l) => l.label);

describe("financialStatement", () => {
  it("is one column when the period has only one kind of boat", () => {
    const s = financialStatement(totals(), [{ key: false, ...totals() }], []);
    expect(s.owners).toBeNull();
    expect(s.fleet).toBeNull();
    expect(s.all.tripCostByKind).toEqual({ FUEL: 0, DOCKAGE: 0, CREW: 0, OTHER: 0 });
  });

  it("splits owners' boats from the KOS fleet, each with its own trip costs, and drops the key", () => {
    const fleet = totals({ ownerPayCents: 0, tripCostCents: 9_000 });
    const s = financialStatement(
      totals({ tripCostCents: 12_000 }),
      [
        { key: false, ...totals({ tripCostCents: 3_000 }) },
        { key: true, ...fleet },
      ],
      [
        { isFleet: false, kind: "FUEL", cents: 3_000 },
        { isFleet: true, kind: "FUEL", cents: 5_000 },
        { isFleet: true, kind: "CREW", cents: 4_000 },
      ]
    );
    expect(s.all.tripCostByKind).toEqual({ FUEL: 8_000, DOCKAGE: 0, CREW: 4_000, OTHER: 0 });
    expect(s.owners?.tripCostByKind.FUEL).toBe(3_000);
    expect(s.fleet).toEqual({
      ...fleet,
      tripCostByKind: { FUEL: 5_000, DOCKAGE: 0, CREW: 4_000, OTHER: 0 },
    });
  });
});

describe("statementLines", () => {
  it("drops a line that's $0 in every column, never the three in bold", () => {
    const { all } = financialStatement(totals(), [], []);
    expect(labels(statementLines([all]))).toEqual([
      "Guest pays",
      "Owner share",
      "Captains",
      "Add-on costs",
      "KOS keeps",
      "Stripe fees",
      "KOS net",
    ]);
    const empty = financialStatement(ZERO, [], []).all;
    expect(statementLines([empty]).map((l) => [l.label, l.strong])).toEqual([
      ["Guest pays", true],
      ["KOS keeps", true],
      ["KOS net", true],
    ]);
  });

  it("keeps a line any column has, with one amount per column and money out marked", () => {
    const s = financialStatement(
      totals({ tripCostCents: 5_000 }),
      [
        { key: false, ...totals() },
        { key: true, ...totals({ tripCostCents: 5_000 }) },
      ],
      [{ isFleet: true, kind: "OTHER", cents: 5_000 }]
    );
    const other = statementLines([s.all, s.owners!, s.fleet!]).find(
      (l) => l.label === "Other trip costs"
    );
    expect(other).toEqual({
      label: "Other trip costs",
      cents: [5_000, 0, 5_000],
      out: true,
      strong: false,
    });
  });

  it("leads with booked and kept when cancelled trips kept money", () => {
    const { all } = financialStatement(
      totals({ cancelledTrips: 2, keptCents: 20_000, grossCents: 353_808 }),
      [],
      []
    );
    expect(labels(statementLines([all])).slice(0, 3)).toEqual([
      "Booked trips",
      "Kept from 2 cancelled trips",
      "Guest pays",
    ]);
  });

  it("says when commission is partly an estimate", () => {
    const { all } = financialStatement(
      totals({ commissionCents: 3_000, commissionEstimated: true }),
      [],
      []
    );
    expect(labels(statementLines([all]))).toContain("Commissions, partly estimated");
  });
});

describe("breakdownRows", () => {
  it("is a year's twelve months, empty ones too, with expenses as guest pays less KOS net", () => {
    const march = totals({ tripCostCents: 1_000 });
    const rows = breakdownRows({ kind: "year", year: 2026 }, [{ key: "2026-03", ...march }]);
    expect(rows).toHaveLength(12);
    expect(rows[0]).toEqual({
      period: { kind: "month", month: "2026-01" },
      trips: 0,
      guestPaysCents: 0,
      expensesCents: 0,
      kosKeepsCents: 0,
      kosNetCents: 0,
    });
    expect(rows[2]).toMatchObject({
      period: { kind: "month", month: "2026-03" },
      trips: 1,
      guestPaysCents: 333_808,
      expensesCents: march.grossCents - march.kosNetCents,
      kosNetCents: march.kosNetCents,
    });
    expect(rows[2].expensesCents + rows[2].kosNetCents).toBe(rows[2].guestPaysCents);
  });

  it("is all time from the first year with trips to the last, gaps as zeros", () => {
    const rows = breakdownRows({ kind: "all" }, [
      { key: "2024", ...totals() },
      { key: "2026", ...totals({ trips: 3 }) },
    ]);
    expect(rows.map((r) => [r.period, r.trips])).toEqual([
      [{ kind: "year", year: 2024 }, 1],
      [{ kind: "year", year: 2025 }, 0],
      [{ kind: "year", year: 2026 }, 3],
    ]);
  });
});

describe("expenses and slots", () => {
  it("takes expenses as everything of guest pays that isn't KOS net, tax, commissions and card fees included", () => {
    // KOS-1042's parts add up to its KOS net.
    const t = totals();
    expect(expensesCents(t)).toBe(
      t.taxCents +
        t.ownerPayCents +
        t.captainCostCents +
        t.addOnCostCents +
        t.tripCostCents +
        t.commissionCents +
        t.stripeFeesCents
    );
  });

  it("keys a year by its months and all time by its years, none without trips", () => {
    expect(slotKeys({ kind: "year", year: 2026 }, [])).toHaveLength(12);
    expect(slotKeys({ kind: "all" }, [])).toEqual([]);
    expect(slotKeys({ kind: "all" }, [{ key: "2027" }, { key: "2025" }])).toEqual([
      "2025",
      "2026",
      "2027",
    ]);
  });

  it("fills a slot per key in the keys' order, zeros where no row shares it", () => {
    expect(slotTotals(["2026-02", "2026-01"], [{ key: "2026-01", ...totals() }])).toEqual([
      {
        key: "2026-02",
        trips: 0,
        grossCents: 0,
        expensesCents: 0,
        kosKeepsCents: 0,
        kosNetCents: 0,
      },
      {
        key: "2026-01",
        trips: 1,
        grossCents: totals().grossCents,
        expensesCents: expensesCents(totals()),
        kosKeepsCents: totals().kosKeepsCents,
        kosNetCents: totals().kosNetCents,
      },
    ]);
  });
});

describe("sourceShares", () => {
  it("gives each source its share of the bookings and of their gross, most first", () => {
    const shares = sourceShares([
      { source: "BROKER", trips: 1, grossCents: 300_000 },
      { source: "DIRECT", trips: 3, grossCents: 600_000 },
      { source: "WEBSITE", trips: 0, grossCents: 0 },
    ]);
    expect(shares).toEqual({
      total: 4,
      totalGrossCents: 900_000,
      rows: [
        {
          source: "DIRECT",
          count: 3,
          grossCents: 600_000,
          share: 0.75,
          grossShare: 600_000 / 900_000,
        },
        {
          source: "BROKER",
          count: 1,
          grossCents: 300_000,
          share: 0.25,
          grossShare: 300_000 / 900_000,
        },
      ],
    });
    expect(shares.rows.reduce((n, r) => n + r.share, 0)).toBe(1);
  });

  it("breaks ties by gross, then by the list's own order", () => {
    const shares = sourceShares([
      { source: "OTHER", trips: 1, grossCents: 0 },
      { source: "GOOGLE", trips: 1, grossCents: 0 },
      { source: "BACH", trips: 1, grossCents: 50_000 },
    ]);
    expect(shares.rows.map((r) => r.source)).toEqual(["BACH", "GOOGLE", "OTHER"]);
  });

  it("gives a share of no gross as 0 while no trip's figures are worked out", () => {
    const shares = sourceShares([{ source: "PHONE", trips: 2, grossCents: 0 }]);
    expect(shares.rows[0]).toMatchObject({ share: 1, grossShare: 0 });
  });

  it("has no rows with no bookings", () => {
    expect(sourceShares([])).toEqual({ total: 0, totalGrossCents: 0, rows: [] });
  });
});

describe("companyEntryRows", () => {
  const recurring = (o: { id: string; startsOn: string; endsOn?: string | null }) => ({
    kind: "EXPENSE" as const,
    category: "RENT" as const,
    label: "Dock office rent",
    monthlyCents: 200_000,
    endsOn: null,
    createdByUserId: null,
    createdByName: "Luke",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...o,
  });
  const november = { from: "2026-11-01", before: "2026-12-01" };

  it("lists the monthly amounts counting in the month first, newest first, then the entries", () => {
    const rows = companyEntryRows(
      [
        {
          id: "e1",
          kind: "INCOME",
          category: "MERCHANDISE",
          label: "Hats",
          amountCents: 4_500,
          occurredOn: "2026-11-03",
          voidsEntryId: null,
          voidReason: null,
          createdByUserId: null,
          createdByName: null,
          createdAt: new Date(),
        },
      ],
      [
        recurring({ id: "old", startsOn: "2026-01-01" }),
        recurring({ id: "new", startsOn: "2026-10-01", endsOn: "2027-02-01" }),
        recurring({ id: "ended", startsOn: "2026-01-01", endsOn: "2026-11-01" }),
        recurring({ id: "later", startsOn: "2026-12-01" }),
      ],
      november,
      "2026-11"
    );
    expect(rows).toEqual([
      expect.objectContaining({
        id: "new",
        every: "month",
        from: "2026-10",
        until: "2027-02",
        cents: 200_000,
      }),
      expect.objectContaining({
        id: "old",
        every: "month",
        from: "2026-01",
        until: null,
        addedBy: "Luke",
      }),
      expect.objectContaining({
        id: "e1",
        every: "once",
        on: "2026-11-03",
        cents: 4_500,
        addedBy: null,
      }),
    ]);
  });
});

describe("brokerRows", () => {
  it("joins earned and paid, drops a broker with neither, and puts the most earned first", () => {
    const rows = brokerRows(
      new Map([
        ["b1", { earnedCents: 1_000, estimated: true }],
        ["b2", { earnedCents: 5_000, estimated: false }],
        ["b3", { earnedCents: 0, estimated: false }],
      ]),
      [{ brokerId: "b4", cents: 2_500 }],
      new Map([
        ["b1", "Ana"],
        ["b2", "Ben"],
        ["b4", "Dee"],
      ])
    );
    expect(rows).toEqual([
      { brokerId: "b2", name: "Ben", earnedCents: 5_000, estimated: false, paidCents: 0 },
      { brokerId: "b1", name: "Ana", earnedCents: 1_000, estimated: true, paidCents: 0 },
      { brokerId: "b4", name: "Dee", earnedCents: 0, estimated: false, paidCents: 2_500 },
    ]);
  });
});

describe("onHandCents", () => {
  it("is what's held, no-boat trips too, less what was paid or held for owners", () => {
    expect(
      onHandCents({
        trips: 2,
        keptCents: 500_000,
        noBoatTrips: 1,
        noBoatCents: 20_000,
        payouts: [
          { status: "PAID", amountCents: 240_000, reversedCents: 40_000 },
          { status: "HELD", amountCents: 100_000, reversedCents: 0 },
          { status: "PENDING", amountCents: 90_000, reversedCents: 0 },
        ],
      })
    ).toBe(500_000 + 20_000 - 200_000 - 100_000);
  });
});

describe("instantsOf", () => {
  it("turns the days into the team's midnights, and leaves an open end open", () => {
    expect(instantsOf({ from: "2026-11-01", before: "2026-12-01" })).toEqual({
      from: new Date("2026-11-01T04:00:00Z"),
      before: new Date("2026-12-01T05:00:00Z"),
    });
    expect(instantsOf({})).toEqual({ from: undefined, before: undefined });
  });
});

describe("periodRegions", () => {
  const regions = [
    { id: "miami", isActive: true },
    { id: "greece", isActive: false },
    { id: "hamptons", isActive: false },
  ];
  const offered = (picked: string | null, sailing: string[] = []) =>
    periodRegions(regions, picked, new Set(sailing)).map((r) => r.id);

  it("are the active ones, and an off one only with trips in the period or when it's picked", () => {
    expect(offered(null)).toEqual(["miami"]);
    expect(offered(null, ["miami", "hamptons"])).toEqual(["miami", "hamptons"]);
    expect(offered("greece")).toEqual(["miami", "greece"]);
    expect(offered("atlantis")).toEqual(["miami"]);
  });
});

describe("financialsCsv", () => {
  const row = (o: Partial<SailTripRow>): SailTripRow => ({
    tripId: "t1",
    number: 1042,
    stage: "COMPLETED",
    customerName: "Ben Carter",
    boatNames: ["Kismet"],
    regionId: "miami",
    source: "WEBSITE",
    bookedAt: new Date("2026-10-19T02:00:00Z"),
    sailsOn: "2026-11-07",
    isFleet: false,
    ...totals(),
    ...o,
  });

  it("writes a line per trip, then the total counting booked trips only", () => {
    const csv = financialsCsv(
      [
        row({}),
        row({
          tripId: "t2",
          number: 1050,
          stage: "CANCELLED",
          customerName: "=Sum, Inc",
          boatNames: [],
          isFleet: true,
          regionId: null,
          source: "PHONE",
          bookedAt: null,
          grossCents: 10_000,
        }),
      ],
      new Map([["miami", "Miami"]])
    );
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(
      "Trip,Sails on,Booked on,Stage,Guest,Boats,Owners' boats or KOS fleet,Region,Source,Guest pays,Tax,Owner share,Captains,Add-on costs,Trip costs,KOS keeps,Commissions,Commission estimated,Stripe fees,KOS net"
    );
    // Booked at 10 PM the night before in New York.
    expect(lines[1]).toBe(
      "KOS-1042,2026-11-07,2026-10-18,Completed,Ben Carter,Kismet,Owners' boats,Miami,Website,3338.08,0.00,2400.00,250.00,200.00,0.00,488.08,0.00,No,48.70,439.38"
    );
    expect(lines[2]).toBe(
      `KOS-1050,2026-11-07,,Cancelled,"'=Sum, Inc",,KOS fleet,,Phone,100.00,0.00,2400.00,250.00,200.00,0.00,488.08,0.00,No,48.70,439.38`
    );
    expect(lines[3]).toBe(
      `"Total, 1 trip",,,,,,,,,3438.08,0.00,4800.00,500.00,400.00,0.00,976.16,0.00,No,97.40,878.76`
    );
    expect(lines[4]).toBe("");
  });

  it("names the file after the period", () => {
    expect(financialsFileName({ kind: "month", month: "2026-11" })).toBe(
      "kos-financials-2026-11.csv"
    );
    expect(financialsFileName({ kind: "year", year: 2026 })).toBe("kos-financials-2026.csv");
    expect(financialsFileName({ kind: "all" })).toBe("kos-financials-all.csv");
  });
});
