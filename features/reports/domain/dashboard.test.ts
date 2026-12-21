import { describe, expect, it } from "vitest";
import type { SailTotals } from "@/features/money/queries/finance.reads";
import {
  UPCOMING_TABS,
  aheadPeriod,
  dashboardTotals,
  fillSlots,
  fromTeamToday,
  inTab,
  paymentsSplit,
  periodTrips,
  seriesSlots,
  seriesWindow,
  sourceCounts,
  stripDays,
  tabDays,
  toTripSlots,
  tripsIn,
  tripsPerDay,
  tuesdayOf,
  upcomingCounts,
  weekBands,
  withToday,
} from "./dashboard";
import type { DepartureDay, DepartureRow, ReadinessChip } from "./today";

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

/** A month's sums, its parts adding up as tripEconomics has them. */
function totals(o: Partial<SailTotals> = {}): SailTotals {
  const t = {
    ...ZERO,
    trips: 3,
    cancelledTrips: 1,
    bookedCents: 900_000,
    keptCents: 10_000,
    grossCents: 910_000,
    taxCents: 63_000,
    ownerPayCents: 500_000,
    captainCostCents: 75_000,
    addOnCostCents: 4_000,
    tripCostCents: 12_000,
    commissionCents: 20_000,
    stripeFeesCents: 9_001,
    paidCents: 600_000,
    balanceCents: 300_000,
    ...o,
  };
  const kosKeepsCents =
    t.grossCents -
    t.taxCents -
    t.ownerPayCents -
    t.captainCostCents -
    t.addOnCostCents -
    t.tripCostCents;
  return {
    ...t,
    kosKeepsCents,
    kosNetCents: kosKeepsCents - t.commissionCents - t.stripeFeesCents,
  };
}

describe("dashboardTotals", () => {
  it("takes GMV as what guests pay, cancelled trips' kept money included, and revenue as KOS net", () => {
    const t = totals();
    expect(dashboardTotals(t)).toEqual({
      gmvCents: 910_000,
      expensesCents: 910_000 - t.kosNetCents,
      revenueCents: t.kosNetCents,
      trips: 3,
      cancelledTrips: 1,
      taxCents: 63_000,
      ownerPayCents: 500_000,
      captainCostCents: 75_000,
      addOnCostCents: 4_000,
      tripCostCents: 12_000,
      commissionCents: 20_000,
      stripeFeesCents: 9_001,
    });
  });

  it("always adds up: GMV is expenses plus revenue, and expenses are their parts", () => {
    for (const o of [
      {},
      { grossCents: 0, ownerPayCents: 0, taxCents: 0, captainCostCents: 0 },
      // A loss: costs over what guests paid.
      { grossCents: 10_000, ownerPayCents: 50_000 },
      { stripeFeesCents: 1, commissionCents: 33_333 },
    ]) {
      const d = dashboardTotals(totals(o));
      expect(d.expensesCents + d.revenueCents).toBe(d.gmvCents);
      expect(d.expensesCents).toBe(
        d.taxCents +
          d.ownerPayCents +
          d.captainCostCents +
          d.addOnCostCents +
          d.tripCostCents +
          d.commissionCents +
          d.stripeFeesCents
      );
    }
  });
});

describe("the chart's slots", () => {
  const row = (key: string, o: Partial<SailTotals> = {}) => ({ key, ...totals(o) });

  it("read nine months before a picked month and two after, a year's twelve, or all time by year", () => {
    expect(seriesWindow({ kind: "month", month: "2026-11" })).toEqual({
      grain: "month",
      range: { from: "2026-02-01", before: "2027-02-01" },
    });
    expect(seriesWindow({ kind: "year", year: 2026 })).toEqual({
      grain: "month",
      range: { from: "2026-01-01", before: "2027-01-01" },
    });
    expect(seriesWindow({ kind: "all" })).toEqual({ grain: "year", range: {} });
  });

  it("give a month's chart every month around it, zeros included, the month itself in the period", () => {
    const slots = seriesSlots(
      { kind: "month", month: "2026-11" },
      [row("2026-03"), row("2026-11", { trips: 5 })],
      "2026-11"
    );
    expect(slots.map((s) => s.key)).toEqual([
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
      "2027-01",
    ]);
    expect(slots.filter((s) => s.inPeriod).map((s) => s.key)).toEqual(["2026-11"]);
    expect(slots.filter((s) => s.ahead).map((s) => s.key)).toEqual(["2026-12", "2027-01"]);
    const nov = slots[9];
    expect(nov).toMatchObject({ label: "November 2026", shortLabel: "Nov", trips: 5 });
    expect(nov.expensesCents + nov.revenueCents).toBe(nov.gmvCents);
    expect(slots[0]).toEqual({
      key: "2026-02",
      label: "February 2026",
      shortLabel: "Feb",
      gmvCents: 0,
      expensesCents: 0,
      revenueCents: 0,
      trips: 0,
      inPeriod: false,
      ahead: false,
    });
  });

  it("mark a month after the team's current one as ahead, whatever month is picked", () => {
    const slots = seriesSlots({ kind: "month", month: "2026-05" }, [], "2026-03");
    expect(slots.filter((s) => s.ahead).map((s) => s.key)).toEqual([
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
    ]);
  });

  it("give a year January to December, all in the period", () => {
    const slots = seriesSlots({ kind: "year", year: 2026 }, [row("2026-07")], "2026-11");
    expect(slots).toHaveLength(12);
    expect(slots[0].key).toBe("2026-01");
    expect(slots[11].key).toBe("2026-12");
    expect(slots.every((s) => s.inPeriod)).toBe(true);
    expect(slots[6].gmvCents).toBe(910_000);
    expect(slots[11].ahead).toBe(true);
    expect(slots[10].ahead).toBe(false);
  });

  it("give all time a bar per year from the first to the last, gaps as zeros", () => {
    const slots = seriesSlots(
      { kind: "all" },
      [row("2023"), row("2026", { trips: 9 }), row("2027", { trips: 1 })],
      "2026-11"
    );
    expect(slots.map((s) => [s.key, s.label, s.shortLabel, s.trips, s.inPeriod, s.ahead])).toEqual([
      ["2023", "2023", "2023", 3, true, false],
      ["2024", "2024", "2024", 0, true, false],
      ["2025", "2025", "2025", 0, true, false],
      ["2026", "2026", "2026", 9, true, false],
      ["2027", "2027", "2027", 1, true, true],
    ]);
  });

  it("give all time no bars without trips", () => {
    expect(seriesSlots({ kind: "all" }, [], "2026-11")).toEqual([]);
  });

  it("fill any run of months, all in the period unless told otherwise", () => {
    const slots = fillSlots(["2026-10", "2026-11"], [row("2026-11")], "2026-11");
    expect(slots.map((s) => [s.key, s.trips, s.inPeriod, s.ahead])).toEqual([
      ["2026-10", 0, true, false],
      ["2026-11", 3, true, false],
    ]);
  });
});

describe("guests' payments", () => {
  it("still to sail is from today, or the period's start when that's later", () => {
    const nov = { from: "2026-11-01", before: "2026-12-01" };
    expect(aheadPeriod(nov, "2026-11-19")).toEqual({ from: "2026-11-19", before: "2026-12-01" });
    expect(aheadPeriod(nov, "2026-10-02")).toEqual(nov);
    expect(aheadPeriod(nov, "2026-11-30")).toEqual({ from: "2026-11-30", before: "2026-12-01" });
  });

  it("has nothing still to sail once the period is over, and all time runs from today", () => {
    expect(aheadPeriod({ from: "2026-10-01", before: "2026-11-01" }, "2026-11-01")).toBeNull();
    expect(aheadPeriod({}, "2026-11-19")).toEqual({ from: "2026-11-19", before: undefined });
  });

  it("splits the balance into trips still to sail and trips that sailed", () => {
    expect(paymentsSplit(totals(), { balanceCents: 120_000 })).toEqual({
      totalCents: 900_000,
      paidCents: 600_000,
      balanceCents: 300_000,
      aheadBalanceCents: 120_000,
      sailedBalanceCents: 180_000,
    });
  });

  it("owes it all on sailed trips when nothing is still to sail", () => {
    expect(paymentsSplit(totals(), null)).toMatchObject({
      aheadBalanceCents: 0,
      sailedBalanceCents: 300_000,
    });
  });
});

const departureRow = (
  tripId: string,
  tripBoatId = `${tripId}-b`,
  chips: ReadinessChip[] = []
): DepartureRow => ({
  tripBoatId,
  tripId,
  tripRef: "KOS-1",
  time: "10:00 AM",
  timeRange: "10:00 AM–2:00 PM",
  boatName: "Bluefin",
  image: null,
  customerName: "Lena",
  guests: "6 guests",
  pickup: null,
  underway: false,
  chips,
});
const day = (date: string, rows: DepartureRow[]): DepartureDay => ({ date, label: date, rows });

describe("upcoming trips per day", () => {
  it("gives every day of the span from today, zeros included, a trip with two boats once", () => {
    const days = [
      day("2026-11-19", [departureRow("t1")]),
      day("2026-11-21", [departureRow("t2", "a"), departureRow("t2", "b"), departureRow("t3")]),
    ];
    const strip = tripsPerDay(days, "2026-11-19", 4);
    expect(strip).toEqual([
      { date: "2026-11-19", label: "Thu, Nov 19", weekend: false, trips: 1 },
      { date: "2026-11-20", label: "Fri, Nov 20", weekend: false, trips: 0 },
      { date: "2026-11-21", label: "Sat, Nov 21", weekend: true, trips: 2 },
      { date: "2026-11-22", label: "Sun, Nov 22", weekend: true, trips: 0 },
    ]);
  });

  it("widens the strip to a departure day its zone puts outside the team's span", () => {
    const later = tripsPerDay([day("2026-11-21", [departureRow("t1")])], "2026-11-19", 2);
    expect(later.map((d) => [d.date, d.trips])).toEqual([
      ["2026-11-19", 0],
      ["2026-11-20", 0],
      ["2026-11-21", 1],
    ]);
    const earlier = tripsPerDay([day("2026-11-18", [departureRow("t1")])], "2026-11-19", 2);
    expect(earlier.map((d) => [d.date, d.trips])).toEqual([
      ["2026-11-18", 1],
      ["2026-11-19", 0],
      ["2026-11-20", 0],
    ]);
  });

  it("counts each trip once across the days", () => {
    expect(
      tripsIn([
        day("2026-11-19", [departureRow("t1")]),
        day("2026-11-20", [departureRow("t1"), departureRow("t2")]),
      ])
    ).toBe(2);
    expect(tripsIn([])).toBe(0);
  });
});

describe("Upcoming's tabs", () => {
  // Mon Dec 21, 2026.
  const today = "2026-12-21";
  const ready: ReadinessChip[] = [
    { kind: "owner", label: "Owner OK", missing: false },
    { kind: "captain", label: "Capt. Luis", missing: false },
    { kind: "money", label: "Paid", missing: false },
  ];
  const lacking = (kind: ReadinessChip["kind"], label: string): ReadinessChip[] =>
    ready.map((c) => (c.kind === kind ? { kind, label, missing: true } : c));
  const both: ReadinessChip[] = [
    { kind: "owner", label: "KOS fleet", missing: false },
    { kind: "captain", label: "No captain", missing: true },
    { kind: "money", label: "Balance overdue", missing: true },
  ];
  const days = [
    day(today, [departureRow("t1", "t1-a", ready)]),
    // A trip with two boats: one waiting on its owner.
    day("2026-12-23", [
      departureRow("t2", "t2-a", lacking("owner", "Waiting on owner")),
      departureRow("t2", "t2-b", ready),
    ]),
    day("2026-12-29", [departureRow("t3", "t3-a", lacking("money", "$1,200 overdue"))]),
    day("2027-01-08", [departureRow("t4", "t4-a", both)]),
    // A balance not yet due, with an Underway-style status chip: nothing to do.
    day("2027-01-12", [
      departureRow("t5", "t5-a", [...ready, { kind: "status", label: "Underway", missing: false }]),
    ]),
  ];
  const ids = (list: DepartureDay[]) => list.flatMap((d) => d.rows.map((r) => r.tripBoatId));

  it("are the two windows, then what's not ready and what's overdue", () => {
    expect(UPCOMING_TABS.map((t) => t.label)).toEqual([
      "Next 30 days",
      "Next 7 days",
      "Not ready",
      "Balance overdue",
    ]);
    expect(stripDays("next7")).toBe(7);
    expect(stripDays("next30")).toBe(30);
    expect(stripDays("notReady")).toBe(30);
    expect(stripDays("overdue")).toBe(30);
  });

  it("list every row on Next 30 days, and today and the six days after on Next 7 days", () => {
    expect(ids(tabDays(days, "next30", today))).toEqual([
      "t1-a",
      "t2-a",
      "t2-b",
      "t3-a",
      "t4-a",
      "t5-a",
    ]);
    expect(ids(tabDays(days, "next7", today))).toEqual(["t1-a", "t2-a", "t2-b"]);
    expect(inTab(departureRow("x"), "next7", "2026-12-27", today)).toBe(true);
    expect(inTab(departureRow("x"), "next7", "2026-12-28", today)).toBe(false);
    // A day before the team's today (a zone still on its yesterday) isn't in the week.
    expect(inTab(departureRow("x"), "next7", "2026-12-20", today)).toBe(false);
  });

  it("run from the team's today: a zone still on its yesterday adds no day and no count", () => {
    const yesterday = day("2026-12-20", [departureRow("t0", "t0-a", ready)]);
    expect(fromTeamToday([yesterday, ...days], today)).toEqual(days);
    expect(fromTeamToday([yesterday], today)).toEqual([]);
    expect(upcomingCounts(fromTeamToday([yesterday, ...days], today), today)).toEqual(
      upcomingCounts(days, today)
    );
  });

  it("list a boat whose owner or captain is missing as not ready, and an overdue balance apart", () => {
    expect(ids(tabDays(days, "notReady", today))).toEqual(["t2-a", "t4-a"]);
    expect(ids(tabDays(days, "overdue", today))).toEqual(["t3-a", "t4-a"]);
    // A day left with none is dropped.
    expect(tabDays(days, "overdue", today).map((d) => d.date)).toEqual([
      "2026-12-29",
      "2027-01-08",
    ]);
  });

  it("count trips, a trip with two boats once", () => {
    expect(upcomingCounts(days, today)).toEqual({ next30: 5, next7: 2, notReady: 2, overdue: 2 });
    expect(upcomingCounts([], today)).toEqual({ next30: 0, next7: 0, notReady: 0, overdue: 0 });
  });

  it("count every amber chip under Not ready or Balance overdue", () => {
    const counted = new Set([
      ...ids(tabDays(days, "notReady", today)),
      ...ids(tabDays(days, "overdue", today)),
    ]);
    const amber = days.flatMap((d) => d.rows.filter((r) => r.chips.some((c) => c.missing)));
    expect(amber.length).toBeGreaterThan(0);
    for (const r of amber) expect(counted.has(r.tripBoatId)).toBe(true);
  });

  it("always have a Today, empty when nothing sails, in date order", () => {
    const later = [day("2026-12-23", [departureRow("t2")])];
    expect(withToday(later, today)).toEqual([
      { date: today, label: "Mon, Dec 21", rows: [] },
      ...later,
    ]);
    // Today is always first: a day before it, in a zone still on its yesterday, isn't listed.
    const yesterday = day("2026-12-20", [departureRow("t0")]);
    expect(withToday([yesterday, ...later], today).map((d) => d.date)).toEqual([
      today,
      "2026-12-23",
    ]);
    // Today already listed: as it is.
    expect(withToday(days, today)).toEqual(days);
  });
});

describe("week bands", () => {
  it("start each week on its Tuesday", () => {
    expect(tuesdayOf("2026-12-22")).toBe("2026-12-22");
    expect(tuesdayOf("2026-12-21")).toBe("2026-12-15");
    expect(tuesdayOf("2026-12-27")).toBe("2026-12-22");
    expect(tuesdayOf("2026-12-28")).toBe("2026-12-22");
  });

  it("go back across the year's turn", () => {
    expect(tuesdayOf("2027-01-03")).toBe("2026-12-29");
    expect(tuesdayOf("2027-01-04")).toBe("2026-12-29");
    expect(tuesdayOf("2027-01-05")).toBe("2027-01-05");
  });

  it("aren't moved by the clocks changing", () => {
    // Clocks go forward Sun Mar 14, 2027 and back Sun Nov 7, 2027.
    expect(tuesdayOf("2027-03-14")).toBe("2027-03-09");
    expect(tuesdayOf("2027-03-15")).toBe("2027-03-09");
    expect(tuesdayOf("2027-03-16")).toBe("2027-03-16");
    expect(tuesdayOf("2027-11-07")).toBe("2027-11-02");
    expect(tuesdayOf("2027-11-08")).toBe("2027-11-02");
    expect(tuesdayOf("2027-11-09")).toBe("2027-11-09");
  });

  it("sit before the first listed day of each later week, with its trips", () => {
    const bands = weekBands([
      day("2026-12-21", [departureRow("t1")]),
      day("2026-12-24", [departureRow("t2")]),
      // The year's turn: one Tuesday-to-Monday week.
      day("2026-12-31", [departureRow("t3"), departureRow("t4", "a"), departureRow("t4", "b")]),
      day("2027-01-02", [departureRow("t5")]),
      day("2027-01-04", [departureRow("t6")]),
      day("2027-01-07", [departureRow("t7")]),
    ]);
    expect([...bands.entries()]).toEqual([
      ["2026-12-24", { label: "Week of Tue, Dec 22", trips: 1 }],
      ["2026-12-31", { label: "Week of Tue, Dec 29", trips: 4 }],
      ["2027-01-07", { label: "Week of Tue, Jan 5", trips: 1 }],
    ]);
  });

  it("give the first week listed none, an empty Today included", () => {
    const bands = weekBands([
      { date: "2026-12-22", label: "Tue, Dec 22", rows: [] },
      day("2026-12-28", [departureRow("t1")]),
      day("2026-12-29", [departureRow("t2")]),
    ]);
    expect([...bands.keys()]).toEqual(["2026-12-29"]);
    expect(weekBands([])).toEqual(new Map());
  });

  it("count the weeks across the clocks going forward as whole weeks", () => {
    const bands = weekBands([
      day("2027-03-08", [departureRow("t1")]),
      day("2027-03-13", [departureRow("t2")]),
      day("2027-03-14", [departureRow("t3")]),
      day("2027-03-15", [departureRow("t4")]),
      day("2027-03-16", [departureRow("t5")]),
    ]);
    expect([...bands.entries()]).toEqual([
      ["2027-03-13", { label: "Week of Tue, Mar 9", trips: 3 }],
      ["2027-03-16", { label: "Week of Tue, Mar 16", trips: 1 }],
    ]);
  });
});

describe("the money-free Trips chart", () => {
  it("keeps Performance's bars with no amount, the period's trips added up", () => {
    const pick = { kind: "month" as const, month: "2026-11" };
    const slots = seriesSlots(
      pick,
      [
        { key: "2026-10", ...totals({ trips: 4 }) },
        { key: "2026-11", ...totals({ trips: 7 }) },
      ],
      "2026-11"
    );
    const trips = toTripSlots(slots);
    expect(trips).toHaveLength(slots.length);
    for (const slot of trips) {
      expect(Object.keys(slot).sort()).toEqual(
        ["ahead", "inPeriod", "key", "label", "shortLabel", "trips"].sort()
      );
      expect(Object.keys(slot).some((k) => k.endsWith("Cents"))).toBe(false);
    }
    expect(trips.find((s) => s.key === "2026-11")).toMatchObject({ trips: 7, inPeriod: true });
    expect(periodTrips(trips)).toBe(7);
    // A year's bars are all in the period.
    expect(
      periodTrips(
        toTripSlots(
          fillSlots(
            ["2026-01", "2026-02"],
            [
              { key: "2026-01", ...totals({ trips: 2 }) },
              { key: "2026-02", ...totals({ trips: 3 }) },
            ],
            "2026-11"
          )
        )
      )
    ).toBe(5);
  });
});

describe("bookings by source without money", () => {
  it("count and share by bookings, with no gross left in", () => {
    const counts = sourceCounts([
      { source: "DIRECT", trips: 3, grossCents: 30_000 },
      { source: "WEBSITE", trips: 1, grossCents: 9_000 },
      { source: "PHONE", trips: 0, grossCents: 0 },
    ]);
    expect(counts).toEqual({
      total: 4,
      rows: [
        { source: "DIRECT", count: 3, share: 0.75 },
        { source: "WEBSITE", count: 1, share: 0.25 },
      ],
    });
    expect(JSON.stringify(counts)).not.toMatch(/gross/i);
  });

  it("break a tie on the list's order, never on which took more", () => {
    // WEBSITE took far more than REFERRAL; ranked on gross it would go first.
    const rows = [
      { source: "WEBSITE" as const, trips: 2, grossCents: 900_000 },
      { source: "REFERRAL" as const, trips: 2, grossCents: 100 },
    ];
    expect(sourceCounts(rows).rows.map((r) => r.source)).toEqual(["REFERRAL", "WEBSITE"]);
    // The same order whatever the gross.
    const flipped = rows.map((r) => ({ ...r, grossCents: r.source === "WEBSITE" ? 1 : 500_000 }));
    expect(sourceCounts(flipped)).toEqual(sourceCounts(rows));
  });
});
