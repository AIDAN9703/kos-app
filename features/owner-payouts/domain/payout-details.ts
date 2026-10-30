import { formatInTimeZone } from "date-fns-tz";

/**
 * An owner's payout details: where their Zelle goes and how they're paid.
 * A change to either redirects money, so it's logged on the owner's
 * timeline and the team is told (AUTH-4). Here: what changed, in words.
 * Pure.
 */

export type PayoutDetailsMethod = "STRIPE" | "ZELLE";

/** When a change was saved, on the team's clock. */
const TEAM_TIMEZONE = "America/New_York";

export interface PayoutDetails {
  zelleContact: string | null;
  payoutMethod: PayoutDetailsMethod | null;
}

/** One changed detail as a label/value line (the team alert, the owner's email). */
export interface PayoutDetailChange {
  /** "Zelle contact" or "Paid by". */
  label: string;
  /** "sam@example.com", "Direct deposit", or "None". */
  was: string;
  now: string;
}

/** As a line's value: "Direct deposit". */
const METHOD_LABELS: Record<PayoutDetailsMethod, string> = {
  STRIPE: "Direct deposit",
  ZELLE: "Zelle",
};

/** Inside a sentence: "paid by direct deposit". */
const METHOD_WORDS: Record<PayoutDetailsMethod, string> = {
  STRIPE: "direct deposit",
  ZELLE: "Zelle",
};

const NONE = "None";

const contactChanged = (before: PayoutDetails, after: PayoutDetails) =>
  (before.zelleContact ?? null) !== (after.zelleContact ?? null);

/** What changed between two setups, the contact first; empty when nothing did. */
export function payoutDetailChanges(
  before: PayoutDetails,
  after: PayoutDetails
): PayoutDetailChange[] {
  const changes: PayoutDetailChange[] = [];
  if (contactChanged(before, after)) {
    changes.push({
      label: "Zelle contact",
      was: before.zelleContact ?? NONE,
      now: after.zelleContact ?? NONE,
    });
  }
  if (before.payoutMethod !== after.payoutMethod) {
    changes.push({
      label: "Paid by",
      was: before.payoutMethod ? METHOD_LABELS[before.payoutMethod] : NONE,
      now: after.payoutMethod ? METHOD_LABELS[after.payoutMethod] : NONE,
    });
  }
  return changes;
}

/** A change as a line's value: "sam@example.com → sam.r@example.com". */
export function changeWords(c: PayoutDetailChange): string {
  return `${c.was} → ${c.now}`;
}

/** "Fri, Oct 30 at 6:05 PM EDT". */
export function changedAtWords(at: Date): string {
  return formatInTimeZone(at, TEAM_TIMEZONE, "EEE, MMM d 'at' h:mm a zzz");
}

/**
 * The timeline line: "Zelle contact changed from sam@example.com to
 * sam.r@example.com", "Zelle contact added: sam@example.com; now paid by
 * Zelle". Empty when nothing changed.
 */
export function payoutDetailsSummary(before: PayoutDetails, after: PayoutDetails): string {
  const clauses: string[] = [];
  if (contactChanged(before, after)) {
    const { zelleContact: was } = before;
    const { zelleContact: now } = after;
    clauses.push(
      !was
        ? `Zelle contact added: ${now}`
        : !now
          ? `Zelle contact removed (was ${was})`
          : `Zelle contact changed from ${was} to ${now}`
    );
  }
  if (before.payoutMethod !== after.payoutMethod) {
    const was = before.payoutMethod ? METHOD_WORDS[before.payoutMethod] : null;
    const now = after.payoutMethod ? METHOD_WORDS[after.payoutMethod] : null;
    clauses.push(
      now
        ? `now paid by ${now}${was ? ` (was ${was})` : ""}`
        : `no payout method chosen (was ${was})`
    );
  }
  const text = clauses.join("; ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
