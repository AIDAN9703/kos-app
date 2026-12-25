import { formatInTimeZone } from "date-fns-tz";
import type { LocalDate } from "@/shared/domain/local-time";
import type { BookedVia, PaymentStatus, TripStage } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import type { TripMoney } from "@/shared/money/trip-money";
import { dayWords } from "@/shared/domain/when-words";
import { awayZone } from "@/shared/domain/zone";

/**
 * How a Trips row reads (PORTALS 9.2): the boat and when, the Paid column,
 * and in the Leads table what a lead asked for and when it came in. Pure and
 * client-safe; times in the trip's zone, named where its clock isn't the
 * team's, and a lead's on the team's clock.
 */

export const BOOKED_VIA_LABELS: Record<BookedVia, string> = {
  REQUEST: "Request",
  STAFF: "Staff",
  INSTANT_BOOK: "Instant book",
};

/** "10 AM", "10:30 AM"; with `meridiem` false, "10" or "10:30". */
function clock(at: Date, timezone: string, meridiem: boolean): string {
  const whole = formatInTimeZone(at, timezone, "mm") === "00";
  const pattern = whole ? "h" : "h:mm";
  return formatInTimeZone(at, timezone, meridiem ? `${pattern} a` : pattern);
}

/**
 * "Sat, Nov 7 · 10 AM–2 PM", "Sun, Nov 15 · 12–4 PM" (one AM or PM when both
 * share it), "Sat, Nov 7 · 8 PM–midnight", and across days
 * "Sat, Nov 7 · 10 AM–Mon, Nov 9 · 6 PM". Days as the rest of the portals
 * write them ("Sat, Nov 7"); the times stay short for the list. The rows sort
 * by the moment, so one on another clock than the team's names it at the end
 * ("Sat, Nov 7 · 10 AM–2 PM CST").
 */
export function compactWhen(startsAt: Date, endsAt: Date, timezone: string): string {
  const away = awayZone(startsAt, timezone) ?? awayZone(endsAt, timezone);
  return `${rangeWords(startsAt, endsAt, timezone)}${away ? ` ${away}` : ""}`;
}

function rangeWords(startsAt: Date, endsAt: Date, timezone: string): string {
  const day = (d: Date) => formatInTimeZone(d, timezone, "EEE, MMM d");
  const ymd = (d: Date) => formatInTimeZone(d, timezone, "yyyy-MM-dd");
  const half = (d: Date) => formatInTimeZone(d, timezone, "a");
  const sameDay = ymd(startsAt) === ymd(endsAt);
  const midnight =
    !sameDay &&
    formatInTimeZone(endsAt, timezone, "HH:mm") === "00:00" &&
    endsAt.getTime() - startsAt.getTime() <= 24 * 3_600_000;
  if (midnight) return `${day(startsAt)} · ${clock(startsAt, timezone, true)}–midnight`;
  if (!sameDay) {
    return `${day(startsAt)} · ${clock(startsAt, timezone, true)}–${day(endsAt)} · ${clock(endsAt, timezone, true)}`;
  }
  const shared = half(startsAt) === half(endsAt);
  return `${day(startsAt)} · ${clock(startsAt, timezone, !shared)}–${clock(endsAt, timezone, true)}`;
}

/** "Wed, Oct 28", or "Fri, Jan 1, 2027" when it isn't this year on `timezone`'s calendar. */

/**
 * What a lead asked for, as the Leads table's What they want reads it: the
 * day ("Sat, Nov 21", or "No date yet") over the group, the boat, the place
 * and the budget ("12 guests · Kismet · sandbar · Budget $3,000"). The year
 * shows only when it isn't this year.
 */
export function leadAsk(
  l: {
    preferredDate: LocalDate | null;
    guestCount: number | null;
    boatName: string | null;
    destination: string | null;
    occasion: string | null;
    budgetCents: number | null;
  },
  now: Date
): { when: string; detail: string | null } {
  const guests = l.guestCount ? `${l.guestCount} ${l.guestCount === 1 ? "guest" : "guests"}` : null;
  const place = l.destination?.trim() || l.occasion?.trim() || null;
  const budget =
    l.budgetCents !== null
      ? `Budget ${formatCents(l.budgetCents, { showZeroCents: false })}`
      : null;
  return {
    // A calendar day: read at noon UTC so it never shifts a day.
    when: l.preferredDate
      ? dayWords(new Date(`${l.preferredDate}T12:00:00Z`), "UTC", now)
      : "No date yet",
    detail: [guests, l.boatName, place, budget].filter(Boolean).join(" · ") || null,
  };
}

/** When a lead came in, as the Leads table's Received reads it: "Mon, Nov 2" over "9:40 AM". */
export function receivedWords(
  at: Date,
  now: Date,
  timezone: string
): { day: string; time: string } {
  return { day: dayWords(at, timezone, now), time: formatInTimeZone(at, timezone, "h:mm a") };
}

/** The Paid column (9.2): Unpaid · Deposit · Paid · Overdue, and Refunded once money went back. */
export type PaidState = "UNPAID" | "DEPOSIT" | "PAID" | "OVERDUE" | "REFUNDED";

export const PAID_LABELS: Record<PaidState, string> = {
  UNPAID: "Unpaid",
  DEPOSIT: "Deposit",
  PAID: "Paid",
  OVERDUE: "Overdue",
  REFUNDED: "Refunded",
};

export function paidState(status: PaymentStatus, overdue: boolean): PaidState {
  if (overdue) return "OVERDUE";
  switch (status) {
    case "PAID":
    case "OVERPAID":
      return "PAID";
    case "DEPOSIT_PAID":
    case "PARTLY_PAID":
      return "DEPOSIT";
    case "PARTLY_REFUNDED":
    case "REFUNDED":
      return "REFUNDED";
    case "UNPAID":
      return "UNPAID";
  }
}

/**
 * A trip's Paid cell: nothing until it's priced, nor on a Lost or Cancelled
 * trip that took no money. The Trips list and a broker's Clients read it.
 */
export function tripPaidState(
  stage: TripStage,
  money: Pick<TripMoney, "totalCents" | "paidCents" | "status" | "overdue">
): PaidState | null {
  const priced = money.totalCents > 0 || money.paidCents > 0;
  const closedUnpaid = (stage === "LOST" || stage === "CANCELLED") && money.paidCents === 0;
  return priced && !closedUnpaid ? paidState(money.status, money.overdue) : null;
}
