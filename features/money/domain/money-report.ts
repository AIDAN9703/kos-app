import { formatTripRef } from "@/shared/domain/trip-ref";
import { localDate } from "@/shared/domain/local-time";
import type { RegionId, TripStage } from "@/shared/domain/values";
import { tripEconomics, type TripMoneyFacts } from "@/shared/money";
import type { MoneyReport, ReportFigures, ReportTripRow } from "../money.types";

/**
 * Money > Report (PORTALS 9.9): the month's trips, by the month they sail,
 * as one set of lines. Guest pays → Owner share → Captains and costs → KOS
 * keeps → Commissions → Stripe fees → KOS net, every figure from
 * tripEconomics, so the Report, the trip's money card and the desk agree.
 * Two columns: owners' boats and the KOS fleet; by region only when more
 * than one region is active. Pure: the door loads the trips.
 */

/** A trip sailing in the month (booked or cancelled), with its money facts. */
export interface ReportTripFact {
  tripId: string;
  number: number;
  stage: TripStage;
  regionId: RegionId | null;
  timezone: string;
  customerName: string;
  firstStartAt: Date | null;
  facts: TripMoneyFacts;
  boatNames: string[];
}

export const EMPTY_FIGURES: ReportFigures = {
  trips: 0,
  guestPaysCents: 0,
  ownerShareCents: 0,
  costsCents: 0,
  taxCents: 0,
  kosKeepsCents: 0,
  commissionCents: 0,
  commissionEstimated: false,
  stripeFeesCents: 0,
  kosNetCents: 0,
};

/** The month `by` months from "YYYY-MM" ("2026-12", 1 → "2027-01"). */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** One trip's figures: what it adds to its month. */
export function tripFigures(facts: TripMoneyFacts): ReportFigures {
  const e = tripEconomics(facts);
  return {
    trips: 1,
    guestPaysCents: e.grossCents,
    ownerShareCents: e.ownerPayCents,
    costsCents: e.captainCostCents + e.addOnCostCents + e.tripCostCents,
    taxCents: e.taxCents,
    kosKeepsCents: e.kosKeepsCents,
    commissionCents: e.commissionCents,
    commissionEstimated: e.commissionEstimated,
    stripeFeesCents: e.stripeFeesCents,
    kosNetCents: e.kosNetCents,
  };
}

export function addFigures(a: ReportFigures, b: ReportFigures): ReportFigures {
  return {
    trips: a.trips + b.trips,
    guestPaysCents: a.guestPaysCents + b.guestPaysCents,
    ownerShareCents: a.ownerShareCents + b.ownerShareCents,
    costsCents: a.costsCents + b.costsCents,
    taxCents: a.taxCents + b.taxCents,
    kosKeepsCents: a.kosKeepsCents + b.kosKeepsCents,
    commissionCents: a.commissionCents + b.commissionCents,
    commissionEstimated: a.commissionEstimated || b.commissionEstimated,
    stripeFeesCents: a.stripeFeesCents + b.stripeFeesCents,
    kosNetCents: a.kosNetCents + b.kosNetCents,
  };
}

const sumFigures = (rows: readonly ReportFigures[]) => rows.reduce(addFigures, EMPTY_FIGURES);

/** Every boat on the trip is KOS's own (its dropped boats count only when none is left). */
export function isFleetTrip(facts: TripMoneyFacts): boolean {
  const onTrip = facts.boats.filter((b) => b.removedAt === null);
  const boats = onTrip.length > 0 ? onTrip : facts.boats;
  return boats.length > 0 && boats.every((b) => b.ownerIsHouse);
}

/**
 * The month's report. `regions` are the active regions in their order; the
 * by-region split shows only when there's more than one.
 */
export function moneyReport(
  month: string,
  trips: readonly ReportTripFact[],
  regions: readonly { id: RegionId; name: string }[]
): MoneyReport {
  const names = new Map(regions.map((r) => [r.id, r.name]));
  const rows: ReportTripRow[] = trips
    .map((t) => ({
      tripId: t.tripId,
      tripRef: formatTripRef(t.number),
      sailsOn: t.firstStartAt ? localDate(t.firstStartAt, t.timezone) : `${month}-01`,
      stage: t.stage,
      guestName: t.customerName,
      boats: t.boatNames.join(", "),
      fleet: isFleetTrip(t.facts),
      regionId: t.regionId,
      regionName: t.regionId ? (names.get(t.regionId) ?? t.regionId) : null,
      ...tripFigures(t.facts),
    }))
    .sort((a, b) => (a.sailsOn === b.sailsOn ? a.tripRef.localeCompare(b.tripRef) : a.sailsOn < b.sailsOn ? -1 : 1));

  return {
    month,
    total: sumFigures(rows),
    owners: sumFigures(rows.filter((r) => !r.fleet)),
    fleet: sumFigures(rows.filter((r) => r.fleet)),
    regions:
      regions.length > 1
        ? regions.map((r) => ({
            regionId: r.id,
            name: r.name,
            figures: sumFigures(rows.filter((t) => t.regionId === r.id)),
          }))
        : [],
    trips: rows,
  };
}

// ── CSV ─────────────────────────────────────────────────────────────────────

/** Dollars with cents and no symbol or commas, as a spreadsheet reads them: "1234.56", "-12.00". */
export function csvAmount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * A text cell: quoted when it holds a comma, a quote or a line break, and
 * never read as a formula (a leading =, +, -, @ is escaped with ').
 */
export function csvText(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const STAGE_WORDS: Partial<Record<TripStage, string>> = {
  RESERVED: "Reserved",
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

const HEADER = [
  "Trip",
  "Sails on",
  "Stage",
  "Guest",
  "Boats",
  "Owners' boats or KOS fleet",
  "Region",
  "Guest pays",
  "Tax",
  "Owner share",
  "Captains and costs",
  "KOS keeps",
  "Commissions",
  "Commission estimated",
  "Stripe fees",
  "KOS net",
];

function amounts(f: ReportFigures): string[] {
  return [
    csvAmount(f.guestPaysCents),
    csvAmount(f.taxCents),
    csvAmount(f.ownerShareCents),
    csvAmount(f.costsCents),
    csvAmount(f.kosKeepsCents),
    csvAmount(f.commissionCents),
    f.commissionEstimated ? "Yes" : "No",
    csvAmount(f.stripeFeesCents),
    csvAmount(f.kosNetCents),
  ];
}

/**
 * The accountant's CSV: one line per trip sailing in the month, then the
 * total. KOS keeps = Guest pays − Tax − Owner share − Captains and costs;
 * KOS net = KOS keeps − Commissions − Stripe fees (PORTALS 2.2's words).
 */
export function reportCsv(report: MoneyReport): string {
  const lines = [HEADER.join(",")];
  for (const t of report.trips) {
    lines.push(
      [
        csvText(t.tripRef),
        t.sailsOn,
        csvText(STAGE_WORDS[t.stage] ?? t.stage),
        csvText(t.guestName),
        csvText(t.boats),
        t.fleet ? "KOS fleet" : "Owners' boats",
        csvText(t.regionName ?? ""),
        ...amounts(t),
      ].join(",")
    );
  }
  lines.push(
    [`Total, ${report.total.trips} ${report.total.trips === 1 ? "trip" : "trips"}`, "", "", "", "", "", "", ...amounts(report.total)]
      .map((cell, i) => (i === 0 ? csvText(cell) : cell))
      .join(",")
  );
  return `${lines.join("\r\n")}\r\n`;
}

/** "kos-money-2026-10.csv" */
export const reportFileName = (month: string) => `kos-money-${month}.csv`;
