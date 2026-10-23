import { format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import type { TripEmailData } from "@/features/trips/trip-email.types";
import { greetingName } from "@/shared/domain/contact";
import type { LocalDate } from "@/shared/domain/local-time";
import { formatCents } from "@/shared/money";
import { strong, type DraftRow, type Inline } from "./draft";

/** The wording helpers the templates share. Pure. */

export const money = (cents: number) => formatCents(cents);

/** "2026-10-30" → "Friday, October 30". A local date needs no time zone. */
export const longDate = (d: LocalDate) => format(parseISO(d), "EEEE, MMMM d");

/** "2026-10-30" → "Oct 30". */
export const shortDate = (d: LocalDate) => format(parseISO(d), "MMM d");

/** An ISO time in the trip's zone: "Sat, Oct 24 at 6:00 PM EDT". */
export const localTime = (iso: string, timezone: string) =>
  formatInTimeZone(new Date(iso), timezone, "EEE, MMM d 'at' h:mm a zzz");

/** "Hi Maria," (a blank name greets "there"). */
export const hi = (name: string | null | undefined) => `Hi ${greetingName(name ?? "")},`;

/** "Azimut 60", or "Azimut 60 + 1 more" for a party. */
export function boatLabel(trip: TripEmailData): string {
  const [first, ...rest] = trip.boats;
  if (!first) return "your yacht";
  return rest.length > 0 ? `${first.name} + ${rest.length} more` : first.name;
}

/** The trip box: its reference, then each boat's name, time, meeting point and guests. */
export function tripRows(trip: TripEmailData): DraftRow[] {
  const rows: DraftRow[] = [{ label: "Trip", value: trip.tripRef }];
  const several = trip.boats.length > 1;
  trip.boats.forEach((boat, index) => {
    const n = several ? ` ${index + 1}` : "";
    rows.push({ label: `Yacht${n}`, value: boat.name, startsGroup: several });
    rows.push({ label: "When", value: boat.localWhen });
    const where = boat.pickupLocation ?? boat.dockInfo;
    if (where) rows.push({ label: "Where", value: where });
    rows.push({ label: "Guests", value: String(boat.guestCount) });
  });
  if (trip.occasion) rows.push({ label: "Occasion", value: trip.occasion });
  return rows;
}

/** "Card processing fee", "Credit card fee", "Processing fee", "Convenience fee", "Fee". */
const CARD_FEE_LABEL =
  /^\s*((credit[\s-]*)?card[\s-]+)?((processing|convenience)[\s-]+)?fees?\s*$/i;

/** The note the data migration put on its residual lines (SCHEMA 8.8): staff wording. */
const MIGRATED_NOTE = /\s*\(before the rebuild\)/i;

/**
 * A line's label, as the guest reads it. The fee is the same however the
 * guest pays, so it's a "Service fee", never a card or processing fee (rule
 * 4.2): an old label that says otherwise is shown as "Service fee". A migrated
 * "Price adjustment (before the rebuild)" reads "Price adjustment".
 */
export function lineLabel(label: string): string {
  const plain = label.replace(MIGRATED_NOTE, "");
  return CARD_FEE_LABEL.test(plain) ? "Service fee" : plain;
}

/**
 * The price box: every line by its own label, then the full price. The service
 * fee is one of the lines and is in the total (rules 4.1 and 4.2).
 */
export function priceRows(lines: TripEmailData["lines"], totalCents: number): DraftRow[] {
  return [
    ...lines.map((l) => ({ label: lineLabel(l.label), value: money(l.amountCents) })),
    { label: "Total", value: money(totalCents), strong: true },
  ];
}

/** What's been paid and what's left, with the due date when something is (rule 8.6). */
export function balanceRows(trip: TripEmailData): DraftRow[] {
  const m = trip.money;
  const rows: DraftRow[] = [
    { label: "Total", value: money(m.totalCents) },
    { label: "Paid", value: money(m.paidCents) },
    { label: "Left to pay", value: money(m.balanceCents), strong: m.balanceCents > 0 },
  ];
  if (m.balanceCents > 0 && m.dueDate) rows.push({ label: "Due by", value: longDate(m.dueDate) });
  return rows;
}

/**
 * "The remaining $1,200.00 is due by Friday, October 30. You can pay it anytime
 * from your trip page." Null when nothing is left.
 */
export function leftToPaySentence(leftCents: number, dueDate: LocalDate | null): Inline | null {
  if (leftCents <= 0) return null;
  return dueDate
    ? [
        "The remaining ",
        strong(money(leftCents)),
        " is due by ",
        strong(longDate(dueDate)),
        ". You can pay it anytime from your trip page.",
      ]
    : [
        "The remaining ",
        strong(money(leftCents)),
        " is due before your trip. You can pay it anytime from your trip page.",
      ];
}

/** The trip's balance as leftToPaySentence words it. */
export function balanceSentence(trip: TripEmailData): Inline | null {
  return leftToPaySentence(trip.money.balanceCents, trip.money.dueDate);
}

/**
 * A text message in the GSM 7-bit alphabet where the copy allows: a single
 * curly quote, dash or middle dot makes the carrier send the whole message in
 * 70-character parts instead of 160. " · " reads as ", ", dashes as "-", and
 * the narrow spaces Intl puts before AM/PM as plain ones.
 */
export function gsmSafe(text: string): string {
  return text
    .replace(/\s+·\s+/g, ", ")
    .replace(/·/g, "-")
    .replace(/[–—−]/g, "-")
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/…/g, "...")
    .replace(/[   ]/g, " ");
}
