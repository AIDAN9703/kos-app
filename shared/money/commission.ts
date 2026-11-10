import type { LocalDate } from "@/shared/domain/local-time";
import type { CommissionBasis, TripStage } from "@/shared/domain/values";
import { formatBps, mulBps, sumCents } from "./cents";
import type { Bps, Cents, CommissionFact } from "./types";

/**
 * Broker commissions (rule 2.6, PORTALS 8.2 and 10.1 rows 34–35, open question 4).
 *
 * Only the broker the trip is assigned to earns, a % of the trip price (Luke's
 * B42): what the guest pays before tax, the service fee included. A broker can
 * check it against the price they quoted, and it says nothing about what KOS
 * keeps. Rows written before that (0099) keep their basis, a % of KOS keeps.
 * The rate and its basis are frozen on the trip when it's booked. Until the
 * trip is done the amount is an estimate, worked out again as the price,
 * refunds and costs change. Completed locks it. A Cancelled trip pays the
 * frozen rate of what was kept after its refunds, worked out until it's paid.
 * A Lost trip pays none. It's payable the day after (payable_on), by Zelle.
 */

/** What the rate is a share of, said one way wherever a rate shows ("10% of the trip price"). */
export const COMMISSION_BASIS_WORDS: Record<CommissionBasis, string> = {
  TRIP_PRICE: "of the trip price",
  KOS_KEEPS: "of what KOS keeps",
};

/** "10% of the trip price". */
export function rateWords(rateBps: Bps, basis: CommissionBasis = "TRIP_PRICE"): string {
  return `${formatBps(rateBps)} ${COMMISSION_BASIS_WORDS[basis]}`;
}

/** What a trip's commission can be a share of, before any commission is taken off. */
export interface CommissionBases {
  kosKeepsCents: Cents;
  /** What the guest pays before tax, the service fee included (what was kept, on a cancel). */
  tripPriceCents: Cents;
}

/** The bases from a trip's economics (tripEconomics): the trip price is the guest's total less tax. */
export function commissionBases(e: {
  grossCents: Cents;
  taxCents: Cents;
  kosKeepsCents: Cents;
}): CommissionBases {
  return { kosKeepsCents: e.kosKeepsCents, tripPriceCents: e.grossCents - e.taxCents };
}

/** A broker's share of the basis on the trip. Nothing on a loss. */
export function commissionAmountCents(baseCents: Cents, rateBps: Bps): Cents {
  return mulBps(Math.max(0, baseCents), rateBps);
}

/** The amount a row's basis names. */
export function commissionBaseCents(basis: CommissionBasis, b: CommissionBases): Cents {
  return basis === "KOS_KEEPS" ? b.kosKeepsCents : b.tripPriceCents;
}

/** Estimate until locked, Owed once locked, Paid; Cancelled pays nothing. */
export type CommissionState = "ESTIMATE" | "OWED" | "PAID" | "CANCELLED";

export interface CommissionDue {
  amountCents: Cents;
  state: CommissionState;
}

/**
 * What one commission row comes to on its trip as it stands. The bases are
 * the trip's today (commissionBases), before any commission; the row's basis
 * picks one (the trip price when it has none).
 * - a CANCELLED row, or any row on a LOST trip: nothing
 * - PAID: what was paid
 * - no rate (a fixed amount, the old spreadsheet's): its amount, owed
 * - locked on a Completed trip: the amount frozen at the lock, owed
 * - on a Cancelled trip: the frozen rate of what was kept, owed
 * - otherwise (booked, not done): the frozen rate of the basis today, an estimate
 */
export function commissionDue(
  row: CommissionFact,
  trip: { stage: TripStage } & CommissionBases
): CommissionDue {
  if (row.status === "CANCELLED" || trip.stage === "LOST") return { amountCents: 0, state: "CANCELLED" };
  if (row.status === "PAID") return { amountCents: row.amountCents, state: "PAID" };
  const rate = row.rateBps ?? null;
  if (rate === null) return { amountCents: row.amountCents, state: "OWED" };
  if (trip.stage === "COMPLETED" && row.lockedAt) return { amountCents: row.amountCents, state: "OWED" };
  const amountCents = commissionAmountCents(commissionBaseCents(row.basis ?? "TRIP_PRICE", trip), rate);
  return { amountCents, state: trip.stage === "CANCELLED" && row.lockedAt ? "OWED" : "ESTIMATE" };
}

/** The trip's commission rows that still count, with what each comes to. */
export function tripCommissions(
  rows: readonly CommissionFact[],
  trip: { stage: TripStage } & CommissionBases
): { totalCents: Cents; estimated: boolean } {
  const due = rows.filter((r) => r.status !== "CANCELLED").map((r) => commissionDue(r, trip));
  return {
    totalCents: sumCents(due.map((d) => d.amountCents)),
    estimated: due.some((d) => d.state === "ESTIMATE"),
  };
}

/** Owed, locked, and payable on or before `day` (the day it's paid, or today). */
export function commissionPayable(
  c: { state: CommissionState; payableOn: LocalDate | null },
  day: LocalDate
): boolean {
  return c.state === "OWED" && c.payableOn !== null && c.payableOn <= day;
}

/** "2026-11-08" → "2026-11": the payroll month a team broker's commission is paid in. */
export function payrollMonthOf(day: LocalDate): string {
  return day.slice(0, 7);
}

/** A broker's commissions, added up: estimates, owed (locked), payable by `today`, paid this year. */
export interface CommissionTotals {
  estimateCents: Cents;
  owedCents: Cents;
  payableCents: Cents;
  paidThisYearCents: Cents;
}

export function commissionTotals(
  lines: readonly { state: CommissionState; amountCents: Cents; payableOn: LocalDate | null; paidOn: LocalDate | null }[],
  today: LocalDate
): CommissionTotals {
  const year = today.slice(0, 4);
  const sum = (keep: (l: (typeof lines)[number]) => boolean) =>
    sumCents(lines.filter(keep).map((l) => l.amountCents));
  return {
    estimateCents: sum((l) => l.state === "ESTIMATE"),
    owedCents: sum((l) => l.state === "OWED"),
    payableCents: sum((l) => commissionPayable(l, today)),
    paidThisYearCents: sum((l) => l.state === "PAID" && l.paidOn !== null && l.paidOn.slice(0, 4) === year),
  };
}
