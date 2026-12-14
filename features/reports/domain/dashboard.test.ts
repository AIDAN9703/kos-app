import { describe, expect, it } from "vitest";
import type { SailTotals } from "@/features/money/queries/finance.reads";
import {
  aheadPeriod,
  dashboardTotals,
  fillSlots,
  paymentsSplit,
  seriesSlots,
  seriesWindow,
  tripsIn,
  tripsPerDay,
} from "./dashboard";
import type { DepartureDay, DepartureRow } from "./today";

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

describe("upcoming trips per day", () => {
  const departureRow = (tripId: string, tripBoatId = `${tripId}-b`): DepartureRow => ({
    tripBoatId,
    tripId,
    tripRef: "KOS-1",
    time: "10:00 AM",
    boatName: "Bluefin",
    customerName: "Lena",
    guests: "6 guests",
    chips: [],
  });
  const day = (date: string, rows: DepartureRow[]): DepartureDay => ({ date, label: date, rows });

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
