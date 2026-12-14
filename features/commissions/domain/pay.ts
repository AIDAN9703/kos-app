import type { LocalDate } from "@/shared/domain/local-time";
import type { CommissionPaidVia } from "@/shared/domain/values";
import { monthWords } from "@/shared/domain/when-words";
import { formatCents, sumCents, type Cents, type CommissionDue } from "@/shared/money";
import { dayWords } from "./commission-words";

/**
 * Paying commissions (PORTALS 9.9, 10.1 row 35): outside brokers by Zelle,
 * Mark paid; team brokers through payroll, Mark {month} paid. Only what's
 * locked and payable by the day it's paid can be paid, at what it comes to
 * then (commissionDue).
 */

interface PayCandidate {
  tripRef: string;
  due: CommissionDue;
  payableOn: LocalDate | null;
}

/** Why these can't be paid on `paidOn`, one sentence each; empty when they can. */
export function payProblems(rows: readonly PayCandidate[], paidOn: LocalDate): string[] {
  return rows.flatMap((r) => {
    if (r.due.state === "PAID") return [`${r.tripRef}'s commission is already paid.`];
    if (r.due.state === "CANCELLED") return [`${r.tripRef} pays no commission.`];
    if (r.due.state === "ESTIMATE" || r.payableOn === null) return [`${r.tripRef} isn't done yet.`];
    if (r.payableOn > paidOn) return [`${r.tripRef}'s commission isn't payable until ${dayWords(r.payableOn)}.`];
    return [];
  });
}

/** Team brokers through payroll, everyone else by Zelle (open question 4). */
export function paidViaFor(isTeam: boolean): CommissionPaidVia {
  return isTeam ? "PAYROLL" : "ZELLE";
}

/** A payroll payment's reference when staff give none: "Payroll October 2026". */
export function payrollReference(month: string): string {
  return `Payroll ${monthWords(month)}`;
}

/** The history line: "Commission paid to Coastline Concierge: $97.62 by Zelle". */
export function paidSummary(name: string, amountCents: Cents, via: CommissionPaidVia): string {
  return `Commission paid to ${name}: ${formatCents(amountCents)} ${via === "PAYROLL" ? "through payroll" : "by Zelle"}`;
}

export function totalOf(rows: readonly { due: CommissionDue }[]): Cents {
  return sumCents(rows.map((r) => r.due.amountCents));
}
