import type { LocalDate } from "@/shared/domain/local-time";
import type { CommissionPaidVia } from "@/shared/domain/values";
import type { CommissionTotals } from "@/shared/money";
import type { BrokerCommissions, CommissionLine, PayrollMonth } from "./domain/commission-lines";

export type { BrokerCommissions, CommissionLine, PayrollMonth, PayrollRow } from "./domain/commission-lines";
export type { CommissionTotals } from "@/shared/money";

/** Money > Commissions (PORTALS 9.9): by broker, and the month's payroll list. */
export interface CommissionsBoardVM {
  today: LocalDate;
  /** Brokers with something owed, or paid this year: payable first. */
  brokers: BrokerCommissions[];
  /** Team brokers on the month's payroll; null when no team broker has a commission. */
  payroll: (PayrollMonth & { prevMonth: string; nextMonth: string }) | null;
  /** Everything still owed, estimates included: the Commissions pill's total. */
  owedCents: number;
}

/**
 * A broker's own Earnings (PORTALS 5.1): owed to them, paid this year, one
 * line per trip (Estimate → Owed → Paid), their rate and how they're paid.
 */
export interface BrokerEarningsVM {
  broker: {
    brokerId: string;
    name: string;
    isTeam: boolean;
    /** Their rate today; each trip keeps the rate it was booked at (line.rateBps). */
    rateBps: number | null;
    /** Team brokers through payroll, outside brokers by Zelle. */
    paidVia: CommissionPaidVia;
  };
  today: LocalDate;
  /** estimateCents (not done), owedCents (locked), payableCents, paidThisYearCents. */
  totals: CommissionTotals;
  /** Unpaid first (soonest payable first), then this year's paid ones (newest first). */
  lines: CommissionLine[];
  /** The lines' trips the broker may open: their own and the unassigned (a trip they brought that someone else works isn't). */
  opensTripIds: string[];
}
