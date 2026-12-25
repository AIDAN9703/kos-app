import { payoutDay } from "@/features/owner-payouts/domain/payout-date";
import { localDate, monthOf, teamToday, TEAM_TIMEZONE, type LocalDate } from "@/shared/domain/local-time";
import type {
  CommissionBasis,
  CommissionPaidVia,
  CommissionStatus,
  TripStage,
} from "@/shared/domain/values";
import { formatTripRef } from "@/shared/domain/trip-ref";
import {
  commissionBases,
  commissionDue,
  commissionPayable,
  commissionTotals,
  sumCents,
  type Cents,
  type CommissionState,
  type CommissionTotals,
} from "@/shared/money";

/**
 * Commission lines, as Money > Commissions (PORTALS 9.9) and a broker's
 * Earnings (5.1) show them. Pure: the doors read the rows with each trip's
 * stored figures, and these work out what each line comes to, its state
 * (Estimate, Owed, Paid), when it's payable, and the groups.
 */

/** A stored commission row with its trip and broker (listCommissionLines). */
export interface CommissionRowFacts {
  id: string;
  tripId: string;
  tripNumber: number;
  stage: TripStage;
  timezone: string;
  boatName: string | null;
  startsAt: Date | null;
  brokerId: string;
  brokerName: string;
  isTeam: boolean;
  brokerRateBps: number | null;
  zelleContact: string | null;
  status: CommissionStatus;
  rateBps: number | null;
  basis: CommissionBasis;
  amountCents: Cents;
  lockedAt: Date | null;
  payableOn: LocalDate | null;
  paidAt: Date | null;
  paidVia: CommissionPaidVia | null;
  reference: string | null;
  /** The trip's stored figures (trip_figures): its bases before commission, and when its last boat ends. Null until worked out. */
  figures: { grossCents: Cents; taxCents: Cents; kosKeepsCents: Cents; lastEndAt: Date | null } | null;
}

export interface CommissionLine {
  id: string;
  tripId: string;
  tripRef: string;
  boatName: string | null;
  /** The trip's first day, where it is. */
  startsOn: LocalDate | null;
  brokerId: string;
  /** The rate frozen on the trip; null for a fixed amount. */
  rateBps: number | null;
  /** What the rate is a share of, frozen with it. */
  basis: CommissionBasis;
  state: Exclude<CommissionState, "CANCELLED">;
  amountCents: Cents;
  /** Locked: the day it's payable. An estimate: the day after the trip, as things stand. */
  payableOn: LocalDate | null;
  /** Owed, locked, and payable by the team's today, the day Mark paid goes by (payCommissions). */
  payable: boolean;
  paidOn: LocalDate | null;
  paidVia: CommissionPaidVia | null;
  reference: string | null;
}

/** The lines that still count (a Lost trip's drop out), each worked out as of `now`. */
export function commissionLines(rows: readonly CommissionRowFacts[], now: Date): CommissionLine[] {
  const out: CommissionLine[] = [];
  const today = teamToday(now);
  for (const r of rows) {
    const trip = r.figures;
    const bases = trip ? commissionBases(trip) : { kosKeepsCents: 0, tripPriceCents: 0 };
    const due = commissionDue(r, { stage: r.stage, ...bases });
    if (due.state === "CANCELLED") continue;
    // An estimate can't be worked out before its trip's figures are: it reads as stored.
    const amountCents = due.state === "ESTIMATE" && !trip ? r.amountCents : due.amountCents;
    const payableOn =
      r.payableOn ?? (due.state === "ESTIMATE" && trip?.lastEndAt ? payoutDay(trip.lastEndAt, r.timezone) : null);
    out.push({
      id: r.id,
      tripId: r.tripId,
      tripRef: formatTripRef(r.tripNumber),
      boatName: r.boatName,
      startsOn: r.startsAt ? localDate(r.startsAt, r.timezone) : null,
      brokerId: r.brokerId,
      rateBps: r.rateBps,
      basis: r.basis,
      state: due.state,
      amountCents,
      payableOn,
      payable: commissionPayable({ state: due.state, payableOn: r.payableOn }, today),
      paidOn: r.paidAt ? localDate(r.paidAt, TEAM_TIMEZONE) : null,
      paidVia: r.paidVia,
      reference: r.reference,
    });
  }
  return out;
}

/** Unpaid first (soonest payable first), then paid (newest first). */
function byWhen(a: CommissionLine, b: CommissionLine): number {
  const paidA = a.state === "PAID";
  const paidB = b.state === "PAID";
  if (paidA !== paidB) return paidA ? 1 : -1;
  if (paidA) return (b.paidOn ?? "").localeCompare(a.paidOn ?? "") || b.tripRef.localeCompare(a.tripRef);
  return (a.payableOn ?? "9999").localeCompare(b.payableOn ?? "9999") || a.tripRef.localeCompare(b.tripRef);
}

/** A broker's lines as they're shown: unpaid, then this year's paid ones. */
export function earningsLines(lines: readonly CommissionLine[], today: LocalDate): CommissionLine[] {
  const year = today.slice(0, 4);
  return lines.filter((l) => l.state !== "PAID" || l.paidOn?.slice(0, 4) === year).sort(byWhen);
}

/** One broker's commissions: who, how they're paid, what's owed, payable and paid this year, and the lines. */
export interface BrokerCommissions {
  brokerId: string;
  name: string;
  isTeam: boolean;
  /** Their own rate today (new bookings freeze it). */
  rateBps: number | null;
  zelleContact: string | null;
  totals: CommissionTotals;
  /** Unpaid lines, then this year's paid ones. */
  lines: CommissionLine[];
  /** Outside brokers: the lines Mark paid would pay now. */
  payableIds: string[];
}

/** Each broker with every line read, last year's paid ones too. */
function linesByBroker(rows: readonly CommissionRowFacts[], lines: readonly CommissionLine[]): BrokerCommissions[] {
  const groups = new Map<string, BrokerCommissions>();
  for (const r of rows) {
    if (groups.has(r.brokerId)) continue;
    groups.set(r.brokerId, {
      brokerId: r.brokerId,
      name: r.brokerName,
      isTeam: r.isTeam,
      rateBps: r.brokerRateBps,
      zelleContact: r.zelleContact,
      totals: { estimateCents: 0, owedCents: 0, payableCents: 0, paidThisYearCents: 0 },
      lines: [],
      payableIds: [],
    });
  }
  for (const line of lines) groups.get(line.brokerId)?.lines.push(line);
  return [...groups.values()];
}

/** A broker's lines, grouped: those with something payable first, then by what's owed, then by name. */
export function brokerCommissions(rows: readonly CommissionRowFacts[], lines: readonly CommissionLine[], today: LocalDate): BrokerCommissions[] {
  const out = linesByBroker(rows, lines)
    .map((g) => {
      const shown = earningsLines(g.lines, today);
      return {
        ...g,
        lines: shown,
        totals: commissionTotals(shown, today),
        payableIds: g.isTeam ? [] : shown.filter((l) => l.payable).map((l) => l.id),
      };
    })
    .filter((g) => g.lines.length > 0);
  return out.sort(
    (a, b) =>
      Number(b.totals.payableCents > 0) - Number(a.totals.payableCents > 0) ||
      b.totals.owedCents + b.totals.estimateCents - (a.totals.owedCents + a.totals.estimateCents) ||
      a.name.localeCompare(b.name)
  );
}

/** One team broker on a month's payroll list. */
export interface PayrollRow {
  brokerId: string;
  name: string;
  rateBps: number | null;
  lines: CommissionLine[];
  totalCents: Cents;
  /** What "Mark {month} paid" pays now: locked, payable by today, unpaid. */
  payableIds: string[];
  payableCents: Cents;
  /** Not payable yet: estimates, or a payable day still to come. */
  laterCents: Cents;
  /** Every line paid: the last day one was. */
  paidOn: LocalDate | null;
}

export interface PayrollMonth {
  /** "2026-10" */
  month: string;
  rows: PayrollRow[];
  totalCents: Cents;
}

/**
 * The payroll list for a month (10.1 row 35): team brokers' commissions
 * payable that month, paid or not. With no month asked for, the oldest month
 * with one still to pay, or else this month. It reads every line, not only
 * this year's paid ones: December's list still shows what was paid in January.
 */
export function payrollMonth(
  rows: readonly CommissionRowFacts[],
  all: readonly CommissionLine[],
  today: LocalDate,
  asked: string | null
): PayrollMonth {
  const team = linesByBroker(rows, all)
    .filter((b) => b.isTeam)
    .sort((a, b) => a.name.localeCompare(b.name));
  const unpaidMonths = team
    .flatMap((b) => b.lines)
    .filter((l) => l.state !== "PAID" && l.payableOn !== null)
    .map((l) => monthOf(l.payableOn!))
    .sort();
  const thisMonth = monthOf(today);
  const month = asked ?? (unpaidMonths.find((m) => m <= thisMonth) ?? thisMonth);
  const list: PayrollRow[] = [];
  for (const b of team) {
    const lines = b.lines.filter((l) => l.payableOn !== null && monthOf(l.payableOn) === month).sort(byWhen);
    if (lines.length === 0) continue;
    const unpaid = lines.filter((l) => l.state !== "PAID");
    const payable = unpaid.filter((l) => l.payable);
    list.push({
      brokerId: b.brokerId,
      name: b.name,
      rateBps: b.rateBps,
      lines,
      totalCents: sumCents(lines.map((l) => l.amountCents)),
      payableIds: payable.map((l) => l.id),
      payableCents: sumCents(payable.map((l) => l.amountCents)),
      laterCents: sumCents(unpaid.filter((l) => !l.payable).map((l) => l.amountCents)),
      paidOn:
        unpaid.length === 0
          ? lines.map((l) => l.paidOn ?? "").sort().at(-1) || null
          : null,
    });
  }
  return { month, rows: list, totalCents: sumCents(list.map((r) => r.totalCents)) };
}

/** What each broker earned on these lines (Financials): their total, and whether any of it is an estimate. */
export function earnedByBroker(
  lines: readonly CommissionLine[]
): Map<string, { earnedCents: Cents; estimated: boolean }> {
  const out = new Map<string, { earnedCents: Cents; estimated: boolean }>();
  for (const l of lines) {
    const had = out.get(l.brokerId) ?? { earnedCents: 0, estimated: false };
    out.set(l.brokerId, {
      earnedCents: had.earnedCents + l.amountCents,
      estimated: had.estimated || l.state === "ESTIMATE",
    });
  }
  return out;
}

/** Everything still owed (estimates and locked), for the Commissions pill. */
export function owedCents(lines: readonly CommissionLine[]): Cents {
  return sumCents(lines.filter((l) => l.state !== "PAID").map((l) => l.amountCents));
}
