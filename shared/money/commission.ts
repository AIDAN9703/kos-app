import type { LocalDate } from "@/shared/domain/local-time";
import type { TripStage } from "@/shared/domain/values";
import { mulBps, sumCents } from "./cents";
import type { Bps, Cents, CommissionFact } from "./types";

/**
 * Broker commissions (rule 2.6, PORTALS 8.2 and 10.1 rows 34–35, open question 4).
 *
 * Only the broker who brought the trip earns, a % of KOS keeps (the service fee
 * included). The rate is frozen on the trip when it's booked. Until the trip is
 * done the amount is an estimate, worked out again from KOS keeps as the price,
 * refunds and costs change. Completed locks it. A Cancelled trip pays the frozen
 * rate of what KOS kept after its refunds, worked out until it's paid. A Lost
 * trip pays none. It's payable the day after (payable_on), outside brokers by
 * Zelle and team brokers through payroll.
 */

/** A broker's share of KOS keeps on the trip. Nothing on a loss. */
export function commissionAmountCents(kosKeepsCents: Cents, rateBps: Bps): Cents {
  return mulBps(Math.max(0, kosKeepsCents), rateBps);
}

/** Estimate until locked, Owed once locked, Paid; Cancelled pays nothing. */
export type CommissionState = "ESTIMATE" | "OWED" | "PAID" | "CANCELLED";

export interface CommissionDue {
  amountCents: Cents;
  state: CommissionState;
}

/**
 * What one commission row comes to on its trip as it stands. `kosKeepsCents`
 * is the trip's KOS keeps today (tripEconomics), before any commission.
 * - a CANCELLED row, or any row on a LOST trip: nothing
 * - PAID: what was paid
 * - no rate (a fixed amount, the old spreadsheet's): its amount, owed
 * - locked on a Completed trip: the amount frozen at the lock, owed
 * - on a Cancelled trip: the frozen rate of what KOS kept, owed
 * - otherwise (booked, not done): the frozen rate of KOS keeps today, an estimate
 */
export function commissionDue(
  row: CommissionFact,
  trip: { stage: TripStage; kosKeepsCents: Cents }
): CommissionDue {
  if (row.status === "CANCELLED" || trip.stage === "LOST") return { amountCents: 0, state: "CANCELLED" };
  if (row.status === "PAID") return { amountCents: row.amountCents, state: "PAID" };
  const rate = row.rateBps ?? null;
  if (rate === null) return { amountCents: row.amountCents, state: "OWED" };
  if (trip.stage === "COMPLETED" && row.lockedAt) return { amountCents: row.amountCents, state: "OWED" };
  const amountCents = commissionAmountCents(trip.kosKeepsCents, rate);
  return { amountCents, state: trip.stage === "CANCELLED" && row.lockedAt ? "OWED" : "ESTIMATE" };
}

/** The trip's commission rows that still count, with what each comes to. */
export function tripCommissions(
  rows: readonly CommissionFact[],
  trip: { stage: TripStage; kosKeepsCents: Cents }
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
