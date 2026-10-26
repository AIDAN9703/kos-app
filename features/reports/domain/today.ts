import { formatInTimeZone } from "date-fns-tz";
import { addDays, localDate, type LocalDate } from "@/shared/domain/local-time";
import type {
  CheckoutOption,
  PaymentMethod,
  PayoutMethod,
  RefundReason,
  TripStage,
} from "@/shared/domain/values";
import { formatCents } from "@/shared/money";
import { ownerOkDue } from "./needs-you";

/**
 * Today's other two blocks (PORTALS 9.1), pure and client-safe:
 * - Next 7 days: each departure with its readiness in words (owner, captain,
 *   money), grouped by the day it sails where it sails.
 * - Recent money: payments in, refunds and owner payouts out, signed.
 */

// ── Next 7 days ─────────────────────────────────────────────────────────────

/** One boat leaving on a booked trip. */
export interface DepartureFacts {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  stage: TripStage;
  boatName: string;
  startsAt: Date;
  timezone: string;
  guestCount: number;
  customerName: string;
  ownerIsHouse: boolean;
  ownerOk: boolean;
  captainName: string | null;
  /** The trip's money today (tripMoney). */
  balanceCents: number;
  overdue: boolean;
}

/** A readiness chip: its words, and whether something is missing (amber). */
export interface ReadinessChip {
  label: string;
  missing: boolean;
}

export interface DepartureRow {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  /** "6:00 PM", where it sails. */
  time: string;
  boatName: string;
  customerName: string;
  guests: string;
  chips: ReadinessChip[];
}

export interface DepartureDay {
  /** "YYYY-MM-DD", where the first boat of the day sails. */
  date: LocalDate;
  /** "Fri Nov 6". */
  label: string;
  rows: DepartureRow[];
}

/** When a missing owner OK counts (Needs you's ownerOkDue): now, and the policy's not-confirmed window. */
export interface OwnerOkWindow {
  now: Date;
  notConfirmedAlertHours: number;
}

/**
 * Owner OK or Waiting on owner; Capt. or No captain; Paid, $X overdue or $X
 * due. A KOS fleet boat reads "KOS fleet", and "KOS fleet, no OK" (amber)
 * only once Needs you asks for it (ownerOkDue): a booked trip inside the
 * not-confirmed window. The page and Needs you say the same thing.
 */
export function readinessChips(
  d: Pick<
    DepartureFacts,
    "stage" | "startsAt" | "ownerIsHouse" | "ownerOk" | "captainName" | "balanceCents" | "overdue"
  >,
  w: OwnerOkWindow
): ReadinessChip[] {
  const fleetOkDue =
    d.ownerIsHouse &&
    !d.ownerOk &&
    ownerOkDue({ stage: d.stage, isHouse: true, startsAt: d.startsAt }, w.now, w.notConfirmedAlertHours);
  const owner: ReadinessChip = d.ownerIsHouse
    ? { label: fleetOkDue ? "KOS fleet, no OK" : "KOS fleet", missing: fleetOkDue }
    : { label: d.ownerOk ? "Owner OK" : "Waiting on owner", missing: !d.ownerOk };
  const captain: ReadinessChip = d.captainName
    ? { label: `Capt. ${d.captainName}`, missing: false }
    : { label: "No captain", missing: true };
  const whole = (c: number) => formatCents(Math.round(c / 100) * 100, { showZeroCents: false });
  const money: ReadinessChip =
    d.balanceCents <= 0
      ? { label: "Paid", missing: false }
      : d.overdue
        ? { label: `${whole(d.balanceCents)} overdue`, missing: true }
        : { label: `${whole(d.balanceCents)} due`, missing: false };
  return [owner, captain, money];
}

/**
 * The departures from today through the sixth day after (`days` in all), by
 * the local day each sails (today counted where the trip is), soonest first.
 */
export function departureDays(
  rows: readonly DepartureFacts[],
  now: Date,
  o: { days: number; notConfirmedAlertHours: number }
): DepartureDay[] {
  const { days } = o;
  const byDay = new Map<LocalDate, { label: string; rows: (DepartureRow & { at: number })[] }>();
  for (const d of [...rows].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
    const today = localDate(now, d.timezone);
    const day = localDate(d.startsAt, d.timezone);
    if (day < today || day > addDays(today, days - 1)) continue;
    const entry = byDay.get(day) ?? {
      label: formatInTimeZone(d.startsAt, d.timezone, "EEE MMM d"),
      rows: [],
    };
    entry.rows.push({
      tripBoatId: d.tripBoatId,
      tripId: d.tripId,
      tripRef: d.tripRef,
      time: formatInTimeZone(d.startsAt, d.timezone, "h:mm a"),
      boatName: d.boatName,
      customerName: d.customerName,
      guests: `${d.guestCount} guest${d.guestCount === 1 ? "" : "s"}`,
      chips: readinessChips(d, { now, notConfirmedAlertHours: o.notConfirmedAlertHours }),
      at: d.startsAt.getTime(),
    });
    byDay.set(day, entry);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, e]) => ({
      date,
      label: e.label,
      rows: e.rows.sort((a, b) => a.at - b.at).map(({ at: _at, ...r }) => r),
    }));
}

/** "Fri 6:00 PM": the next boat to leave, for the empty Needs you. */
export function nextDepartureLabel(rows: readonly DepartureFacts[], now: Date): string | null {
  const next = [...rows]
    .filter((d) => d.startsAt.getTime() > now.getTime())
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  return next ? formatInTimeZone(next.startsAt, next.timezone, "EEE h:mm a") : null;
}

// ── Recent money ────────────────────────────────────────────────────────────

export type MoneyMoveFacts =
  | {
      kind: "payment";
      id: string;
      at: Date;
      timezone: string;
      tripId: string;
      tripRef: string;
      amountCents: number;
      option: CheckoutOption | null;
      method: PaymentMethod;
    }
  | {
      kind: "refund";
      id: string;
      at: Date;
      timezone: string;
      tripId: string;
      tripRef: string;
      amountCents: number;
      correction: boolean;
      reason: RefundReason;
    }
  | {
      kind: "payout";
      id: string;
      at: Date;
      timezone: string;
      tripId: string;
      tripRef: string;
      /** What went out, less what was pulled back; negative on a void row. */
      amountCents: number;
      method: PayoutMethod;
      ownerName: string;
      isVoid: boolean;
    };

export interface MoneyLine {
  id: string;
  /** "Nov 5". */
  date: string;
  label: string;
  detail: string;
  /** "+$2,140.00" or "−$2,950.00". */
  amount: string;
  incoming: boolean;
  tripId: string;
}

const OPTION_LABELS: Record<CheckoutOption, string> = {
  DEPOSIT: "Deposit",
  FULL: "Paid in full",
  BALANCE: "Balance",
};

/** How it was paid, as the money rail says it: "card", "Zelle". */
const METHOD_WORDS: Record<PaymentMethod, string> = {
  CARD: "card",
  BANK_DEBIT: "bank",
  BNPL: "pay over time",
  ZELLE: "Zelle",
  CASH: "cash",
  CHECK: "check",
  WIRE: "wire",
  MARKETPLACE: "marketplace",
  OTHER: "other",
};

const REASON_WORDS: Record<RefundReason, string> = {
  CANCELLATION: "cancellation",
  GOODWILL: "goodwill",
  PRICE_CHANGE: "price change",
  DUPLICATE: "paid twice",
  MISTAKE: "mistake",
  OTHER: "other",
};

const PAYOUT_LABELS: Record<PayoutMethod, string> = {
  STRIPE: "Direct deposit",
  ZELLE: "Zelle",
  OUTSIDE_APP: "Paid outside the app",
};

/** "+$2,140.00", "−$320.00" (a true minus sign). */
export function signedCents(cents: number): string {
  return `${cents < 0 ? "−" : "+"}${formatCents(Math.abs(cents))}`;
}

/** One money move as a line of the rail: money in is positive, money out negative. */
export function moneyLine(m: MoneyMoveFacts): MoneyLine {
  const date = formatInTimeZone(m.at, m.timezone, "MMM d");
  const base = { id: `${m.kind}:${m.id}`, date, tripId: m.tripId };
  if (m.kind === "payment") {
    return {
      ...base,
      label: m.option ? OPTION_LABELS[m.option] : "Payment",
      detail: `${m.tripRef} · ${METHOD_WORDS[m.method]}`,
      amount: signedCents(m.amountCents),
      incoming: true,
    };
  }
  if (m.kind === "refund") {
    return {
      ...base,
      label: m.correction ? "Correction" : "Refund",
      detail: `${m.tripRef} · ${REASON_WORDS[m.reason]}`,
      amount: signedCents(-m.amountCents),
      incoming: false,
    };
  }
  return {
    ...base,
    label: m.isVoid ? "Payout voided" : PAYOUT_LABELS[m.method],
    detail: `${m.ownerName} · ${m.tripRef}`,
    amount: signedCents(-m.amountCents),
    incoming: m.amountCents < 0,
  };
}

/** The newest `limit` moves, newest first. */
export function moneyLines(moves: readonly MoneyMoveFacts[], limit: number): MoneyLine[] {
  return [...moves]
    .sort((a, b) => b.at.getTime() - a.at.getTime() || b.id.localeCompare(a.id))
    .slice(0, limit)
    .map(moneyLine);
}
