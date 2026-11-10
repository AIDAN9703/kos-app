import { format, parse } from "date-fns";
import { autoPayoutDate } from "@/features/owner-accounts/owner-accounts.constants";
import type { OwnerPayState } from "@/features/owner-dashboard/owner.types";
import { ownerPayState, type ChipTone } from "@/features/owner-dashboard/owner-presentation";
import { localDate, type LocalDate } from "@/shared/domain/local-time";
import type { PayoutStatus } from "@/shared/domain/values";
import type { PayoutHold, PayoutPosition } from "@/shared/money/owner";
import type { Cents } from "@/shared/money/types";
import { payoutDay } from "./payout-date";

/**
 * Admin's side of the payout words (PORTALS 8.7): the same states the owner
 * reads in payout-words.ts (ownerPayState decides them), in the team's
 * words. The owner face's Money and the trip's money card both say these.
 * Pure, client-safe.
 */

export type AdminPayoutKey =
  | "SET"
  | "HELD"
  | "TO_RELEASE"
  | "RELEASES"
  | "ZELLE_DUE"
  | "IN_FLIGHT"
  | "PAID"
  | "PAID_TO_PREVIOUS"
  | "DECIDE"
  | "DISPUTE"
  | "FAILED"
  | "REVERSED";

export interface AdminPayoutWords {
  key: AdminPayoutKey;
  /** "Held in their Stripe · releases Sun, Nov 8" */
  text: string;
  tone: ChipTone;
}

/** "This year" is the team's, where the desk is, never the server's clock. */
const TEAM_TIMEZONE = "America/New_York";

const TONES: Record<AdminPayoutKey, ChipTone> = {
  SET: "muted",
  HELD: "info",
  TO_RELEASE: "warning",
  RELEASES: "info",
  ZELLE_DUE: "warning",
  IN_FLIGHT: "info",
  PAID: "success",
  PAID_TO_PREVIOUS: "muted",
  DECIDE: "warning",
  DISPUTE: "warning",
  FAILED: "destructive",
  REVERSED: "muted",
};

const words = (key: AdminPayoutKey, text: string): AdminPayoutWords => ({ key, text, tone: TONES[key] });

/**
 * "2026-11-08" as "Sun, Nov 8", with the year when it isn't `now`'s ("Fri,
 * Jan 1, 2027"), as the trip pages say a day. "MMM d" is the short form a
 * payment's day takes ("Nov 9", "Dec 19, 2025").
 */
export function payoutDayLabel(
  day: LocalDate,
  now: Date = new Date(),
  pattern: "EEE, MMM d" | "MMM d" = "EEE, MMM d"
): string {
  const thisYear = day.slice(0, 4) === localDate(now, TEAM_TIMEZONE).slice(0, 4);
  return format(parse(day, "yyyy-MM-dd", now), thisYear ? pattern : `${pattern}, yyyy`);
}

/**
 * The words for one trip boat's owner pay, or null when nothing is owed.
 * - payState: ownerPayState (the owner's words read the same state)
 * - autoPaid: the daily run pays it (direct deposit); otherwise someone sends a Zelle
 * - released: a super admin released it (B37); direct deposit waits for that
 * - payoutOn: the local day it goes out (autoPayoutDate once released, or payoutDay), when known
 * - paidOn: the local day of the last payout that paid it
 * - lastStatus: the latest payout row's status (corrections left out)
 * - now: when it's read; a day in another year says its year
 */
export function adminPayoutWords(i: {
  payState: OwnerPayState;
  autoPaid: boolean;
  released: boolean;
  payoutOn: LocalDate | null;
  paidOn: LocalDate | null;
  lastStatus: PayoutStatus | null;
  now?: Date;
}): AdminPayoutWords | null {
  const now = i.now ?? new Date();
  const on = i.payoutOn ? ` ${payoutDayLabel(i.payoutOn, now)}` : "";

  // A payout that came back is the thing to say while nothing else is on its way.
  if (i.payState === "TO_BE_PAID" || i.payState === "NONE") {
    if (i.lastStatus === "FAILED") return words("FAILED", "Payout failed");
    if (i.lastStatus === "REVERSED") return words("REVERSED", "Reversed");
  }

  switch (i.payState) {
    case "BOOKED":
      // Direct deposit is released once the trip is over, so there's no day yet.
      if (i.autoPaid || !i.payoutOn) return words("SET", "Owner pay set");
      return words("SET", `Owner pay set · Zelle due${on}`);
    case "TO_BE_PAID":
      if (!i.autoPaid) return words("ZELLE_DUE", `Zelle due${on}`);
      return i.released ? words("RELEASES", `Releases${on}`) : words("TO_RELEASE", "To release");
    case "HELD":
      if (!i.released) return words("HELD", "Held in their Stripe · to release");
      return words("HELD", `Held in their Stripe${i.payoutOn ? ` · releases${on}` : ""}`);
    case "SENDING":
      return words("IN_FLIGHT", "Payout in flight");
    case "PAID":
      return words("PAID", i.paidOn ? `Paid ${payoutDayLabel(i.paidOn, now, "MMM d")}` : "Paid");
    case "PAID_TO_PREVIOUS":
      return words("PAID_TO_PREVIOUS", "Paid to the previous owner");
    case "DECIDING":
    case "ON_HOLD":
      return words("DECIDE", "Decide owner pay");
    case "DISPUTE":
      return words("DISPUTE", "Held: dispute");
    case "NONE":
      return null;
  }
}

/** The words inside a sentence ("4-hour net · held in their Stripe"): lower case, but Zelle stays Zelle. */
export function inSentence(text: string): string {
  return text.startsWith("Zelle") ? text : text.charAt(0).toLowerCase() + text.slice(1);
}

/** One payout row as the words need it (any owner's, a correction or not). */
export interface PayoutRowFact {
  amountCents: Cents;
  reversedCents: Cents;
  status: PayoutStatus;
  /** When it reached the bank, for PAID rows. */
  paidAt: Date | null;
  /** When it was made: the latest row is the one that speaks. */
  createdAt: Date | null;
  /** A void row, or a row that was voided: neither speaks for itself. */
  isCorrection?: boolean;
}

/** The latest payout row's status, corrections left out; null with none. */
export function lastPayoutStatus(rows: readonly PayoutRowFact[]): PayoutStatus | null {
  const time = (r: PayoutRowFact) => (r.createdAt ?? r.paidAt)?.getTime() ?? 0;
  const latest = rows.filter((r) => !r.isCorrection).sort((a, b) => time(b) - time(a))[0];
  return latest?.status ?? null;
}

/**
 * The local day a line's pay goes out: the daily run's for direct deposit
 * once a super admin released it (null before), the day after the trip for
 * Zelle.
 */
export function linePayoutOn(
  line: { endsAt: Date; timezone: string; autoPaid: boolean; releasedAt: Date | null },
  now: Date
): LocalDate | null {
  if (!line.autoPaid) return payoutDay(line.endsAt, line.timezone);
  if (!line.releasedAt) return null;
  return localDate(autoPayoutDate(line.endsAt, line.timezone, now), line.timezone);
}

/**
 * The words for one payout line (owner-payouts' PayoutLine): its state from
 * what holds it and what went out, its day from how it's paid (the daily
 * run's day for released direct deposit, the day after the trip for Zelle). `rows`
 * are its payouts; `paidToYouCents`, what this owner was paid of it, tells
 * a trip paid to the boat's previous owner.
 */
export function payoutLineWords(
  line: {
    hold: PayoutHold | null;
    position: PayoutPosition;
    endsAt: Date;
    timezone: string;
    autoPaid: boolean;
    releasedAt: Date | null;
  },
  rows: readonly PayoutRowFact[],
  now: Date,
  paidToYouCents?: number
): AdminPayoutWords | null {
  const payState = ownerPayState(
    { hold: line.hold, position: line.position, endsAt: line.endsAt, paidToYouCents },
    now
  );
  const lastPaid = rows
    .filter((r) => r.status === "PAID" && !r.isCorrection && r.paidAt !== null)
    .sort((a, b) => (b.paidAt?.getTime() ?? 0) - (a.paidAt?.getTime() ?? 0))[0];
  return adminPayoutWords({
    payState,
    autoPaid: line.autoPaid,
    released: line.releasedAt !== null,
    payoutOn: linePayoutOn(line, now),
    paidOn: lastPaid?.paidAt ? localDate(lastPaid.paidAt, line.timezone) : null,
    lastStatus: lastPayoutStatus(rows),
    now,
  });
}
