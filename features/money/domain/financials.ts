import {
  BOOKING_SOURCE_LABELS,
  STAGE_LABELS,
  TRIP_COST_KIND_LABELS,
} from "@/features/trips/trip-presentation";
import { csvAmount, csvText } from "@/shared/domain/csv";
import {
  localDate,
  monthOf,
  monthsEndingWith,
  startOfLocalDay,
  TEAM_TIMEZONE,
  type LocalMonth,
} from "@/shared/domain/local-time";
import { periodParam, slotPeriod, type Period, type PeriodPick } from "@/shared/domain/period";
import { formatTripRef } from "@/shared/domain/trip-ref";
import {
  BOOKING_SOURCES,
  TRIP_COST_KINDS,
  type BookingSource,
  type TripCostKind,
} from "@/shared/domain/values";
import { monthsCounted, sentToOwnersCents, sumCents, type Cents } from "@/shared/money";
import type {
  BreakdownRowVM,
  BrokerRowVM,
  CompanyEntryVM,
  FinancialsVM,
  SourceShares,
  StatementColumn,
  StatementTripVM,
} from "../money.types";
import type {
  CompanyEntryListRow,
  CompanyRecurringListRow,
} from "../queries/company-entries.reads";
import type { SailTotals, SailTripRow, UnsailedMoney } from "../queries/finance.reads";

/**
 * Money > Financials, folded from the finance reads: the statement's columns
 * and lines, the breakdown, the entries list and the accountant's CSV. Every
 * amount was worked out by shared/money when the trip's figures were stored;
 * nothing here applies a rule, it only lays the sums out. Pure.
 */

/** A Financials or dashboard link's ?period and ?region: text or nothing (financialsScope checks them). */
export interface PeriodParams {
  period: string | null;
  region: string | null;
}

/** The link's params as given: anything but one string (a repeated param, say) is none. */
export function periodParams(raw: { period?: unknown; region?: unknown }): PeriodParams {
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  return { period: text(raw.period), region: text(raw.region) };
}

/**
 * The regions Financials and the dashboard pick from: the active ones, a switched-off one with
 * trips sailing in the period (its past stays readable on its own), and the one picked, so a step
 * to another month keeps it.
 */
export function periodRegions<R extends { id: string; isActive: boolean }>(
  regions: readonly R[],
  picked: string | null,
  sailing: ReadonlySet<string>
): R[] {
  return regions.filter((r) => r.isActive || r.id === picked || sailing.has(r.id));
}

/**
 * The period's days as instants on the team's calendar: money in, bookings
 * and commission paid count by when they happened, against one bank
 * statement.
 */
export function instantsOf(range: Period): { from?: Date; before?: Date } {
  return {
    from: range.from ? startOfLocalDay(range.from, TEAM_TIMEZONE) : undefined,
    before: range.before ? startOfLocalDay(range.before, TEAM_TIMEZONE) : undefined,
  };
}

/** A column: the totals (without a grouping's key) and their trip costs by kind. */
function column(
  { key, ...totals }: SailTotals & { key?: boolean },
  costs: readonly { kind: TripCostKind; cents: Cents }[]
): StatementColumn {
  const byKind = (kind: TripCostKind) =>
    sumCents(costs.filter((c) => c.kind === kind).map((c) => c.cents));
  return {
    ...totals,
    tripCostByKind: Object.fromEntries(TRIP_COST_KINDS.map((k) => [k, byKind(k)])) as Record<
      TripCostKind,
      number
    >,
  };
}

/** All trips, and owners' boats and the KOS fleet apart when the period has both. */
export function financialStatement(
  all: SailTotals,
  byFleet: readonly (SailTotals & { key: boolean })[],
  costs: readonly { isFleet: boolean; kind: TripCostKind; cents: Cents }[]
): FinancialsVM["statement"] {
  const owners = byFleet.find((r) => !r.key);
  const fleet = byFleet.find((r) => r.key);
  return {
    all: column(all, costs),
    owners:
      owners && fleet
        ? column(
            owners,
            costs.filter((c) => !c.isFleet)
          )
        : null,
    fleet:
      owners && fleet
        ? column(
            fleet,
            costs.filter((c) => c.isFleet)
          )
        : null,
  };
}

/**
 * The words for the parts of Expenses (GMV less KOS net), the statement's
 * and the dashboard's Expenses hint alike, so one sum has one name.
 */
export const EXPENSE_LABELS = {
  ownerPay: "Owner share",
  captains: "Captains",
  addOns: "Add-on costs",
  tax: "Tax",
  commissions: "Commissions",
  stripeFees: "Stripe fees",
} as const;

/** One line of the statement, an amount per column. */
export interface StatementLine {
  label: string;
  cents: number[];
  /** Money going out of what the guest paid: written with a minus. */
  out: boolean;
  /** Guest pays, KOS keeps and KOS net: in bold, and shown even at $0. */
  strong: boolean;
}

/**
 * Guest pays down to KOS net, one amount per column. Booked trips and what
 * cancelled ones kept lead it only when something was kept; any other line
 * that's $0 in every column is left out.
 */
export function statementLines(columns: readonly StatementColumn[]): StatementLine[] {
  const line = (
    label: string,
    cents: (c: StatementColumn) => number,
    style: { out?: boolean; strong?: boolean } = {}
  ): StatementLine => ({
    label,
    cents: columns.map(cents),
    out: style.out ?? false,
    strong: style.strong ?? false,
  });
  const [all] = columns;
  const estimated = columns.some((c) => c.commissionEstimated);
  const lines = [
    ...(all.keptCents !== 0
      ? [
          line("Booked trips", (c) => c.bookedCents),
          line(
            `Kept from ${all.cancelledTrips} cancelled ${all.cancelledTrips === 1 ? "trip" : "trips"}`,
            (c) => c.keptCents
          ),
        ]
      : []),
    line("Guest pays", (c) => c.grossCents, { strong: true }),
    line(EXPENSE_LABELS.ownerPay, (c) => c.ownerPayCents, { out: true }),
    line(EXPENSE_LABELS.captains, (c) => c.captainCostCents, { out: true }),
    line(EXPENSE_LABELS.addOns, (c) => c.addOnCostCents, { out: true }),
    ...TRIP_COST_KINDS.map((kind) =>
      line(
        kind === "OTHER" ? "Other trip costs" : TRIP_COST_KIND_LABELS[kind],
        (c) => c.tripCostByKind[kind],
        { out: true }
      )
    ),
    line(EXPENSE_LABELS.tax, (c) => c.taxCents, { out: true }),
    line("KOS keeps", (c) => c.kosKeepsCents, { strong: true }),
    line(
      estimated ? `${EXPENSE_LABELS.commissions}, partly estimated` : EXPENSE_LABELS.commissions,
      (c) => c.commissionCents,
      {
        out: true,
      }
    ),
    line(EXPENSE_LABELS.stripeFees, (c) => c.stripeFeesCents, { out: true }),
    line("KOS net", (c) => c.kosNetCents, { strong: true }),
  ];
  return lines.filter((l) => l.strong || l.cents.some((c) => c !== 0));
}

/** The month's trips, as its list shows them. */
export function statementTrips(rows: readonly SailTripRow[]): StatementTripVM[] {
  return rows.map((r) => ({
    tripId: r.tripId,
    tripRef: formatTripRef(r.number),
    guestName: r.customerName,
    sailsOn: r.sailsOn,
    boats: r.boatNames.join(", "),
    fleet: r.isFleet,
    cancelled: r.stage === "CANCELLED",
    kosKeepsCents: r.kosKeepsCents,
    kosNetCents: r.kosNetCents,
  }));
}

/**
 * Everything of what guests pay that isn't KOS net: tax, owner share,
 * captains, add-on and trip costs, commissions and card fees. Financials and
 * the dashboard both call this "Expenses", so Guest pays (GMV) is Expenses
 * plus KOS net, exactly.
 */
export function expensesCents(t: Pick<SailTotals, "grossCents" | "kosNetCents">): Cents {
  return t.grossCents - t.kosNetCents;
}

/** A month's or a year's sums, as the breakdown and the dashboard's bars show them. */
export interface SlotTotals {
  /** "YYYY-MM" or "YYYY". */
  key: string;
  trips: number;
  grossCents: Cents;
  expensesCents: Cents;
  kosKeepsCents: Cents;
  kosNetCents: Cents;
}

/**
 * A year's twelve months, or all time's years from the first with trips to
 * the last (none without trips). `rows` are sailTotalsBy's for that grain.
 */
export function slotKeys(
  pick: { kind: "year"; year: number } | { kind: "all" },
  rows: readonly { key: string }[]
): string[] {
  if (pick.kind === "year") return monthsEndingWith(`${pick.year}-12`, 12);
  const years = rows.map((r) => Number(r.key));
  if (years.length === 0) return [];
  const first = Math.min(...years);
  return Array.from({ length: Math.max(...years) - first + 1 }, (_, i) => String(first + i));
}

/** A slot per key, in the keys' order, from the row that shares its key; a key with no row is all zeros. */
export function slotTotals(
  keys: readonly string[],
  rows: readonly (SailTotals & { key: string })[]
): SlotTotals[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return keys.map((key) => {
    const t = byKey.get(key);
    return {
      key,
      trips: t?.trips ?? 0,
      grossCents: t?.grossCents ?? 0,
      expensesCents: t ? expensesCents(t) : 0,
      kosKeepsCents: t?.kosKeepsCents ?? 0,
      kosNetCents: t?.kosNetCents ?? 0,
    };
  });
}

/** A year by month, or all time by year (slotKeys), empty ones too. */
export function breakdownRows(
  pick: { kind: "year"; year: number } | { kind: "all" },
  rows: readonly (SailTotals & { key: string })[]
): BreakdownRowVM[] {
  return slotTotals(slotKeys(pick, rows), rows).map((t) => ({
    period: slotPeriod(t.key),
    trips: t.trips,
    guestPaysCents: t.grossCents,
    expensesCents: t.expensesCents,
    kosKeepsCents: t.kosKeepsCents,
    kosNetCents: t.kosNetCents,
  }));
}

/**
 * The month's other income and overhead as entered: the monthly amounts that
 * count in it first, newest first, then its one-off entries (already newest
 * first; a removed one and its void aren't listed).
 */
export function companyEntryRows(
  entries: readonly CompanyEntryListRow[],
  recurring: readonly CompanyRecurringListRow[],
  range: Period,
  thisMonth: LocalMonth
): CompanyEntryVM[] {
  const monthly: CompanyEntryVM[] = recurring
    .filter((r) => monthsCounted(r, range, thisMonth) > 0)
    .reverse()
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      category: r.category,
      label: r.label,
      cents: r.monthlyCents,
      addedBy: r.createdByName,
      every: "month",
      from: monthOf(r.startsOn),
      until: r.endsOn ? monthOf(r.endsOn) : null,
    }));
  const once: CompanyEntryVM[] = entries.map((e) => ({
    id: e.id,
    kind: e.kind,
    category: e.category,
    label: e.label,
    cents: e.amountCents,
    addedBy: e.createdByName,
    every: "once",
    on: e.occurredOn,
  }));
  return [...monthly, ...once];
}

/**
 * Commission by broker: earned on the trips sailing in the period, and paid
 * in it. A broker with neither is left out; the most earned first.
 */
export function brokerRows(
  earned: ReadonlyMap<string, { earnedCents: Cents; estimated: boolean }>,
  paid: readonly { brokerId: string; cents: Cents }[],
  names: ReadonlyMap<string, string>
): BrokerRowVM[] {
  const paidBy = new Map(paid.map((p) => [p.brokerId, p.cents]));
  return [...new Set([...earned.keys(), ...paidBy.keys()])]
    .map((brokerId) => ({
      brokerId,
      name: names.get(brokerId) ?? "A broker",
      earnedCents: earned.get(brokerId)?.earnedCents ?? 0,
      estimated: earned.get(brokerId)?.estimated ?? false,
      paidCents: paidBy.get(brokerId) ?? 0,
    }))
    .filter((b) => b.earnedCents !== 0 || b.paidCents !== 0)
    .sort(
      (a, b) =>
        b.earnedCents - a.earnedCents || b.paidCents - a.paidCents || a.name.localeCompare(b.name)
    );
}

/**
 * Should be on hand: guest money KOS holds for trips still to sail, less what
 * already went to their owners. A trip with no boat left has no end, so it
 * isn't still to sail; its money is held all the same.
 */
export function onHandCents(u: UnsailedMoney): Cents {
  return u.keptCents + u.noBoatCents - sentToOwnersCents(u.payouts);
}

const SOURCE_ORDER = new Map(BOOKING_SOURCES.map((s, i) => [s, i]));

/**
 * bookingsBySource's rows as shares of the whole, most first (then the most
 * gross, then the list's own order). No bookings, no rows.
 */
export function sourceShares(
  rows: readonly { source: BookingSource; trips: number; grossCents: Cents }[]
): SourceShares {
  const counted = rows.filter((r) => r.trips > 0);
  const total = counted.reduce((n, r) => n + r.trips, 0);
  const totalGrossCents = sumCents(counted.map((r) => r.grossCents));
  return {
    total,
    totalGrossCents,
    rows: counted
      .map((r) => ({
        source: r.source,
        count: r.trips,
        grossCents: r.grossCents,
        share: r.trips / total,
        grossShare: totalGrossCents > 0 ? r.grossCents / totalGrossCents : 0,
      }))
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.grossCents - a.grossCents ||
          (SOURCE_ORDER.get(a.source) ?? 0) - (SOURCE_ORDER.get(b.source) ?? 0)
      ),
  };
}

// ── CSV ─────────────────────────────────────────────────────────────────────

const HEADER = [
  "Trip",
  "Sails on",
  "Booked on",
  "Stage",
  "Guest",
  "Boats",
  "Owners' boats or KOS fleet",
  "Region",
  "Source",
  "Guest pays",
  "Tax",
  "Owner share",
  "Captains",
  "Add-on costs",
  "Trip costs",
  "KOS keeps",
  "Commissions",
  "Commission estimated",
  "Stripe fees",
  "KOS net",
];

type Amounts = Pick<
  SailTripRow,
  | "grossCents"
  | "taxCents"
  | "ownerPayCents"
  | "captainCostCents"
  | "addOnCostCents"
  | "tripCostCents"
  | "kosKeepsCents"
  | "commissionCents"
  | "commissionEstimated"
  | "stripeFeesCents"
  | "kosNetCents"
>;

function amounts(a: Amounts): string[] {
  return [
    csvAmount(a.grossCents),
    csvAmount(a.taxCents),
    csvAmount(a.ownerPayCents),
    csvAmount(a.captainCostCents),
    csvAmount(a.addOnCostCents),
    csvAmount(a.tripCostCents),
    csvAmount(a.kosKeepsCents),
    csvAmount(a.commissionCents),
    a.commissionEstimated ? "Yes" : "No",
    csvAmount(a.stripeFeesCents),
    csvAmount(a.kosNetCents),
  ];
}

/**
 * The accountant's CSV: one line per trip sailing in the period (cancelled
 * ones too, with what they kept), by sail date then ref, then the total. The
 * total's count is the booked trips, as the statement's. Booked on is the
 * team's calendar day.
 */
export function financialsCsv(
  rows: readonly SailTripRow[],
  regionNames: ReadonlyMap<string, string>
): string {
  const lines = [HEADER.join(",")];
  for (const r of rows) {
    lines.push(
      [
        csvText(formatTripRef(r.number)),
        r.sailsOn ?? "",
        r.bookedAt ? localDate(r.bookedAt, TEAM_TIMEZONE) : "",
        csvText(STAGE_LABELS[r.stage]),
        csvText(r.customerName),
        csvText(r.boatNames.join(", ")),
        r.isFleet ? "KOS fleet" : "Owners' boats",
        csvText(r.regionId ? (regionNames.get(r.regionId) ?? r.regionId) : ""),
        csvText(BOOKING_SOURCE_LABELS[r.source]),
        ...amounts(r),
      ].join(",")
    );
  }
  const sum = (cents: (r: SailTripRow) => number) => sumCents(rows.map(cents));
  const trips = rows.filter((r) => r.stage !== "CANCELLED").length;
  const total = amounts({
    grossCents: sum((r) => r.grossCents),
    taxCents: sum((r) => r.taxCents),
    ownerPayCents: sum((r) => r.ownerPayCents),
    captainCostCents: sum((r) => r.captainCostCents),
    addOnCostCents: sum((r) => r.addOnCostCents),
    tripCostCents: sum((r) => r.tripCostCents),
    kosKeepsCents: sum((r) => r.kosKeepsCents),
    commissionCents: sum((r) => r.commissionCents),
    commissionEstimated: rows.some((r) => r.commissionEstimated),
    stripeFeesCents: sum((r) => r.stripeFeesCents),
    kosNetCents: sum((r) => r.kosNetCents),
  });
  lines.push(
    [
      csvText(`Total, ${trips} ${trips === 1 ? "trip" : "trips"}`),
      ...Array(8).fill(""),
      ...total,
    ].join(",")
  );
  return `${lines.join("\r\n")}\r\n`;
}

/** "kos-financials-2026-11.csv", "kos-financials-2026.csv", "kos-financials-all.csv". */
export const financialsFileName = (pick: PeriodPick) => `kos-financials-${periodParam(pick)}.csv`;
