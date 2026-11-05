import type { LocalDate } from "@/shared/domain/local-time";
import type { CommissionTotals } from "@/shared/money";
import type { NotEarning } from "./domain/broker-rates";
import type { BrokerCommissions, CommissionLine, PayrollMonth } from "./domain/commission-lines";

export type { BrokerCommissions, CommissionLine, PayrollMonth, PayrollRow } from "./domain/commission-lines";
export type { CommissionTotals } from "@/shared/money";

/** Money > Commissions (PORTALS 9.9): by broker, and the month's payroll list. */
export interface CommissionsBoardVM {
  today: LocalDate;
  /** Brokers with something owed, or paid this year: payable first. */
  brokers: BrokerCommissions[];
  /** Team brokers' older commissions on the month's payroll (they earn nothing new); null when there are none. */
  payroll: (PayrollMonth & { prevMonth: string; nextMonth: string }) | null;
  /** Everything still owed, estimates included: the Commissions pill's total. */
  owedCents: number;
  /** Mark paid: a super admin's (commission:manage). */
  canPay: boolean;
}

/**
 * Money > Commissions' Broker rates (PORTALS 9.9): every active broker
 * record, the team first, then A to Z, including brokers with no commission
 * yet. Only an outside broker who signs in, and isn't an admin, earns.
 */
export interface BrokerRatesVM {
  brokers: {
    brokerId: string;
    name: string;
    isTeam: boolean;
    /** Their usual rate, null when none (no commission); a booked trip keeps its own. */
    rateBps: number | null;
    /** Why this record earns nothing (a team one, no login, an admin's), or null: it earns, by Zelle. */
    notEarning: NotEarning | null;
  }[];
  /** commission:manage; without it the rows are read-only. */
  canEdit: boolean;
}

/**
 * A broker's own Earnings (PORTALS 5.1): owed to them, paid this year, one
 * line per trip (Estimate → Owed → Paid), and their rate. Only a broker
 * earns; a team record, or an admin's, keeps its older lines and earns
 * nothing new.
 */
export interface BrokerEarningsVM {
  broker: {
    /** Their rate today; each trip keeps the rate it was booked at (line.rateBps). */
    rateBps: number | null;
    /** Why this record earns nothing (the team's, an admin's), or null: it earns, by Zelle. */
    notEarning: NotEarning | null;
  };
  today: LocalDate;
  /** estimateCents (not done), owedCents (locked), payableCents, paidThisYearCents. */
  totals: CommissionTotals;
  /** Unpaid first (soonest payable first), then this year's paid ones (newest first). */
  lines: CommissionLine[];
  /** The lines' trips the broker may open: those still assigned to them. */
  opensTripIds: string[];
}
