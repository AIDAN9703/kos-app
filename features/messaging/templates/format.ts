import { format, parseISO } from "date-fns";
import type { TripEmailData } from "@/features/trips/trip-email.types";
import { greetingName } from "@/shared/domain/contact";
import type { LocalDate } from "@/shared/domain/local-time";
import { withZone } from "@/shared/domain/zone";
import { balanceIsClearing, formatCents } from "@/shared/money";
import { strong, type DraftRow, type Inline } from "./draft";

/** The wording helpers the templates share. Pure. */

export const money = (cents: number) => formatCents(cents);

/** "2026-10-30" → "Friday, October 30". A local date needs no time zone. */
export const longDate = (d: LocalDate) => format(parseISO(d), "EEEE, MMMM d");

/** "2026-10-30" → "Oct 30". */
export const shortDate = (d: LocalDate) => format(parseISO(d), "MMM d");

/** An ISO time in the trip's zone: "Sat, Oct 24 at 6:00 PM EDT". */
export const localTime = (iso: string, timezone: string) =>
  withZone(new Date(iso), timezone, "EEE, MMM d 'at' h:mm a");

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

/**
 * The row that stands in for "Due by" while a bank payment that covers what's
 * left is clearing (balanceIsClearing): the guest has paid, so no email names
 * a due date or asks for it again. Null otherwise.
 */
export function clearingRow(leftCents: number, clearingCents: number): DraftRow | null {
  return balanceIsClearing({ balanceCents: leftCents, clearingCents })
    ? { label: "Bank payment clearing", value: money(clearingCents) }
    : null;
}

/**
 * The sentence that stands in for leftToPaySentence in the same case: "Your
 * bank payment of $1,040.00 is still clearing, so there's nothing more to pay
 * now." Null otherwise.
 */
function clearingSentence(leftCents: number, clearingCents: number): Inline | null {
  return balanceIsClearing({ balanceCents: leftCents, clearingCents })
    ? [
        "Your bank payment of ",
        strong(money(clearingCents)),
        " is still clearing, so there's nothing more to pay now.",
      ]
    : null;
}

/**
 * What the guest is still asked for: what's left, less a bank payment on its
 * way for part of it. All of what's left with nothing clearing; 0 when one
 * covers it.
 */
export function stillToPayCents(leftCents: number, clearingCents: number): number {
  return Math.max(0, leftCents - Math.max(0, clearingCents));
}

/**
 * The rows under "Left to pay": the bank payment clearing, when one is, and
 * the due date unless that payment covers all of what's left (clearingRow).
 * One that covers only part is followed by what's to pay after it clears,
 * which is what the due date stands for.
 */
export function leftRows(
  leftCents: number,
  clearingCents: number,
  dueDate: LocalDate | null
): DraftRow[] {
  const covered = clearingRow(leftCents, clearingCents);
  if (covered) return [covered];
  if (leftCents <= 0) return [];
  const rows: DraftRow[] = [];
  if (clearingCents > 0) {
    rows.push(
      { label: "Bank payment clearing", value: money(clearingCents) },
      { label: "To pay after it clears", value: money(stillToPayCents(leftCents, clearingCents)) }
    );
  }
  if (dueDate) rows.push({ label: "Due by", value: longDate(dueDate) });
  return rows;
}

/** What's been paid and what's left, with the due date when something is (rule 8.6). */
export function balanceRows(trip: TripEmailData): DraftRow[] {
  const m = trip.money;
  return [
    { label: "Total", value: money(m.totalCents) },
    { label: "Paid", value: money(m.paidCents) },
    { label: "Left to pay", value: money(m.balanceCents), strong: m.balanceCents > 0 },
    ...leftRows(m.balanceCents, m.clearingCents, m.dueDate),
  ];
}

/**
 * "The remaining $1,200.00 is due by Friday, October 30. You can pay it anytime
 * from your trip page." Null when nothing is left.
 */
function leftToPaySentence(leftCents: number, dueDate: LocalDate | null): Inline | null {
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

/**
 * What's left as leftToPaySentence words it, or clearingSentence while a bank
 * payment that covers it is clearing. One that covers only part: "Your bank
 * payment of $500.00 is still clearing. The remaining $540.00 is due by
 * Friday, October 30." with no "pay it anytime", since nothing can be paid
 * online until it lands. Null when nothing is left.
 */
export function leftSentence(
  leftCents: number,
  clearingCents: number,
  dueDate: LocalDate | null
): Inline | null {
  const covered = clearingSentence(leftCents, clearingCents);
  if (covered) return covered;
  if (clearingCents <= 0 || leftCents <= 0) return leftToPaySentence(leftCents, dueDate);
  return [
    "Your bank payment of ",
    strong(money(clearingCents)),
    " is still clearing. The remaining ",
    strong(money(stillToPayCents(leftCents, clearingCents))),
    ...(dueDate ? [" is due by ", strong(longDate(dueDate)), "."] : [" is due before your trip."]),
  ];
}

/** The trip's balance, as leftSentence words it. */
export function balanceSentence(trip: TripEmailData): Inline | null {
  const m = trip.money;
  return leftSentence(m.balanceCents, m.clearingCents, m.dueDate);
}
