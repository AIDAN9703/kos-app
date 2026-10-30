import { formatInTimeZone } from "date-fns-tz";
import type { LocalDate } from "@/shared/domain/local-time";
import type { BookedVia, PaymentStatus } from "@/shared/domain/values";

/**
 * How a Trips row reads (PORTALS 9.2): the boat and when, what a lead asked
 * for, and the Paid column. Pure and client-safe; times in the trip's zone.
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
 * write them ("Sat, Nov 7"); the times stay short for the list.
 */
export function compactWhen(startsAt: Date, endsAt: Date, timezone: string): string {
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

/** "Sat, Nov 21" for a calendar date. */
function localDay(d: LocalDate): string {
  return formatInTimeZone(new Date(`${d}T12:00:00Z`), "UTC", "EEE, MMM d");
}

/**
 * What a lead asked for, as the Boat and when column reads it: "Wants Sat,
 * Nov 21" over "12 guests · Kismet · sandbar". With no date, the boat or
 * the group leads.
 */
export function leadWants(l: {
  preferredDate: LocalDate | null;
  guestCount: number | null;
  boatName: string | null;
  destination: string | null;
  occasion: string | null;
}): { title: string; detail: string | null } {
  const guests = l.guestCount ? `${l.guestCount} ${l.guestCount === 1 ? "guest" : "guests"}` : null;
  const place = l.destination?.trim() || l.occasion?.trim() || null;
  if (l.preferredDate) {
    const detail = [guests, l.boatName, place].filter(Boolean).join(" · ");
    return { title: `Wants ${localDay(l.preferredDate)}`, detail: detail || null };
  }
  if (l.boatName) {
    const detail = [guests, place].filter(Boolean).join(" · ");
    return { title: `Wants ${l.boatName}`, detail: detail || "No date yet" };
  }
  return { title: "No date yet", detail: [guests, place].filter(Boolean).join(" · ") || null };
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
