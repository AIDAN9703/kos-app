import type { ClientRow } from "@/features/customers/customer.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type { CommissionTotals } from "@/shared/money";
import type { NotEarning } from "./domain/broker-rates";
import type { BrokerCommissions, CommissionLine, PayrollMonth } from "./domain/commission-lines";

export type { BrokerCommissions, CommissionLine, PayrollRow } from "./domain/commission-lines";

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
 * Money > Commissions' Broker rates (PORTALS 9.9), read-only, A to Z: the
 * active brokers who can earn (an outside broker who signs in, not an
 * admin), including those with no commission yet, and an active record with
 * no login still owed something. Each opens the broker's page, where the
 * rate is set.
 */
export interface BrokerRatesVM {
  brokers: {
    brokerId: string;
    name: string;
    /** Their person page. */
    href: string;
    /** Their usual rate, null when none (no commission); a booked trip keeps its own. */
    rateBps: number | null;
    /** "no-login" for a record with no login still owed something, else null: it earns, by Zelle. */
    notEarning: NotEarning | null;
  }[];
}

/**
 * The Broker panel on a broker's person page (PORTALS 9.7): their rate and
 * Zelle (a super admin edits both), what they're owed and were paid this
 * year by the same rule as Money > Commissions and their own Earnings, and
 * their clients. Mark paid stays on Money > Commissions.
 */
export interface BrokerPanelVM {
  brokerId: string;
  /**
   * How the panel shows:
   * - "earns": an outside broker who signs in (the broker role, not an
   *   admin, not a team record): Rate, Zelle, Owed, Paid this year, Clients.
   * - "team": a record that can't earn (a team record, an admin's): one line.
   * - "former": their broker role was taken away, and something is still
   *   owed or was paid this year: read-only, "No longer a broker".
   * - null: no panel (a record with no login, whose rows are its Details; a
   *   former broker with nothing owed or paid this year).
   */
  show: "earns" | "team" | "former" | null;
  /**
   * The rate, Zelle, owed and paid are shown (commission:view-all). False:
   * they're null below because the viewer may not see them, not because
   * they're unset (brokerPanelFor).
   */
  money: boolean;
  /** Their usual rate, null when none; a booked trip keeps its own. */
  rateBps: number | null;
  /** Where their Zelle goes, tidy (an email lowercased, a phone +1XXXXXXXXXX), or null. */
  zelleContact: string | null;
  /** Why the record earns nothing (the team's, no login, an admin's), or null: it earns. */
  notEarning: NotEarning | null;
  /** estimateCents (not done), owedCents (locked), payableCents, paidThisYearCents. */
  totals: CommissionTotals | null;
  /** What the Owed row shows: locked and estimate together, as Commissions and Earnings do. */
  owedCents: number | null;
  /** "$120.00 locked · $80.00 estimate", or "Nothing owed right now". */
  owedLine: string | null;
  paidThisYearCents: number | null;
  /** All their clients. */
  clientCount: number;
  /** Their clients by name, at most 50: the person page's Clients tab. */
  clients: ClientRow[];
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
    /** Where KOS sends their Zelle (a super admin enters it), or null. */
    zelleContact: string | null;
  };
  today: LocalDate;
  /** estimateCents (not done), owedCents (locked), payableCents, paidThisYearCents. */
  totals: CommissionTotals;
  /** Unpaid first (soonest payable first), then this year's paid ones (newest first). */
  lines: CommissionLine[];
  /** The lines' trips the broker may open: those still assigned to them. */
  opensTripIds: string[];
}
