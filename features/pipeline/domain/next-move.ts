import { formatInTimeZone } from "date-fns-tz";
import { replyDueAt } from "@/features/inquiries/domain/inquiry-status";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { CAPTAIN_DUE_HOURS, firstName } from "@/features/reports/domain/needs-you";
import type { AttentionFlag } from "@/features/trips/domain/attention";
import { ownerAskable } from "@/features/trips/domain/owner-ask";
import { awaitsOwner, ownerJob, type OwnerJob } from "@/features/trips/domain/owner-job";
import {
  diffDays,
  localDate,
  startOfLocalDay,
  TEAM_TIMEZONE,
  type LocalDate,
} from "@/shared/domain/local-time";
import type {
  BookedVia,
  InquiryStatus,
  OwnerDeclineReason,
  TripStage,
} from "@/shared/domain/values";
import { teamTime } from "@/shared/domain/zone";
import { formatCents } from "@/shared/money/cents";

/**
 * Who has the ball, and by when (PORTALS 9.2's Next column): the one rule
 * behind a row's gold verb or its countdown chip, the Waiting-on filter and
 * the Open lane's order. Pure and client-safe.
 *
 * - **do**: the ball is with us. One gold verb, often with a name in it
 *   ("Send Ben the pay link").
 * - **wait**: someone else has it, with when it's due: "Owner · 18h left",
 *   "Guest · pay by 9 PM". Staff act on both, so they're on the team's clock.
 *   A broker waits on an admin for owner pay.
 * - **ready**: booked, paid in full, every boat has its OK and a captain.
 * - **none**: nothing left to do (Done, Closed).
 *
 * The owner's OK follows ownerJob (PORTALS 7.10): while an ask's clock runs
 * the owner has the ball ("Owner · 18h left"); no answer, a short-notice ask
 * or under 3 hours to go is Answer for {owner}; a no, or a late yes that
 * found the date taken, is Offer another boat. A Requested trip on an Ask
 * boat not asked yet is Ask {owner} and send.
 */

export type Party = "us" | "owner" | "guest";
export const WAITING_ON = ["us", "owner", "guest"] as const;
type WaitingOn = (typeof WAITING_ON)[number];

export const WAITING_ON_LABELS: Record<WaitingOn, string> = {
  us: "Us",
  owner: "Owner",
  guest: "Guest",
};

export type NextVerb =
  | "REPLY"
  | "BUILD_TRIP"
  | "PRICE"
  | "SET_OWNER_PAY"
  | "SEND_QUOTE"
  | "SEND_QUOTE_AGAIN"
  | "ASK_AND_SEND"
  | "ANSWER_FOR_OWNER"
  | "OFFER_ANOTHER_BOAT"
  | "ASSIGN_CAPTAIN"
  | "SEND_BALANCE_LINK"
  | "NUDGE"
  | "REFUND"
  | "MOVE_OR_REFUND"
  | "SEE_DISPUTE"
  | "REVIEW_REFUND"
  | "FIX_CLASH"
  | "DECIDE_OWNER_PAY";

/** The boat a verb is about: whose OK to record, which boat needs a captain. */
export interface NextBoat {
  tripBoatId: string;
  boatName: string;
  /** As staff say it (ownerShortName): "Harbor Line", "KOS fleet". */
  ownerName: string;
  fleet: boolean;
}

export type Next =
  | {
      kind: "do";
      verb: NextVerb;
      label: string;
      /** When it's due; null when nothing sets a time. */
      dueAt: Date | null;
      /** Money or calendar trouble: first in the Open lane, whatever the time. */
      urgent: boolean;
      boat: NextBoat | null;
    }
  | { kind: "wait"; party: Party; label: string; dueAt: Date | null }
  | { kind: "ready"; label: string }
  | { kind: "none" };

interface LeadNextFacts {
  kind: "lead";
  status: InquiryStatus;
  firstRepliedAt: Date | null;
  createdAt: Date;
}

/** A boat still on the trip. */
export interface TripBoatNextFacts {
  tripBoatId: string;
  boatName: string;
  startsAt: Date;
  ownerName: string;
  ownerIsHouse: boolean;
  ownerOk: boolean;
  hasCaptain: boolean;
  /** The captain is on another trip at this time, which also keeps a Reserved trip from being confirmed. */
  captainClash: boolean;
  /** An owner's boat with no owner pay set (a KOS fleet boat never has any). */
  ownerPayMissing: boolean;
  /** Where the owner's answer stands (ownerJob): the ask and its deadline, a no. */
  askedAt: Date | null;
  dueAt: Date | null;
  declinedAt: Date | null;
  declineReason: OwnerDeclineReason | null;
  dateTakenAt: Date | null;
}

export interface TripNextFacts {
  kind: "trip";
  stage: TripStage;
  bookedVia: BookedVia;
  createdAt: Date;
  guestName: string;
  timezone: string;
  totalCents: number;
  balanceCents: number;
  refundDueCents: number;
  clearingCents: number;
  dueDate: LocalDate | null;
  holdExpiresAt: Date | null;
  /** attentionFlags, already cut to what the viewer may see (no owner pay for brokers). */
  flags: readonly AttentionFlag[];
  /** The boats still on the trip, first start first. */
  boats: readonly TripBoatNextFacts[];
  /** Whose pay waits on a decision (OWNER_PAY_DECISION), as staff say it; null when unclear. */
  decisionOwner: string | null;
}

export interface NextOptions {
  now: Date;
  /** The policy's not-confirmed window: an owner's OK is due this long before the start. */
  notConfirmedAlertHours: number;
  /**
   * The policy's balance reminder. Not read any more: the reminder emails go
   * by themselves (this many days before, and on the due date), so the link
   * is staff's only once the balance is overdue. Optional so the trip page
   * can stop passing it.
   */
  balanceReminderDays?: number;
  /** Admins. A broker never sees owner pay (section 9), so its steps read as an admin's job. */
  seesOwnerPay: boolean;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function act(
  verb: NextVerb,
  label: string,
  o: { dueAt?: Date | null; urgent?: boolean; boat?: NextBoat | null } = {}
): Next {
  return { kind: "do", verb, label, dueAt: o.dueAt ?? null, urgent: o.urgent ?? false, boat: o.boat ?? null };
}

function wait(party: Party, label: string, dueAt: Date | null = null): Next {
  return { kind: "wait", party, label, dueAt };
}

// ── Words ───────────────────────────────────────────────────────────────────

/** "9 PM", or "9:30 PM", on the team's clock; "9 PM EST" when the boat is on another one. */
function clock(at: Date, boatTimezone: string): string {
  const whole = formatInTimeZone(at, TEAM_TIMEZONE, "mm") === "00";
  return teamTime(at, whole ? "h a" : "h:mm a", boatTimezone);
}

/** "Nov 14" for a calendar date. */
function dayOf(d: LocalDate): string {
  return formatInTimeZone(new Date(`${d}T12:00:00Z`), "UTC", "MMM d");
}

/**
 * Time left until a deadline: "45m left", "18h left" inside two days,
 * "5d left" inside two weeks, then "by Nov 28", the team's day. "Overdue"
 * once it's passed.
 */
export function timeLeftWords(dueAt: Date, now: Date): string {
  const ms = dueAt.getTime() - now.getTime();
  if (ms <= 0) return "overdue";
  if (ms < HOUR_MS) return `${Math.max(1, Math.floor(ms / MINUTE_MS))}m left`;
  if (ms < 2 * DAY_MS) return `${Math.floor(ms / HOUR_MS)}h left`;
  if (ms < 14 * DAY_MS) return `${Math.floor(ms / DAY_MS)}d left`;
  return `by ${formatInTimeZone(dueAt, TEAM_TIMEZONE, "MMM d")}`;
}

/**
 * When a quote's hold ends, as the time the guest should pay by: "pay by 9 PM"
 * today, "pay by Fri 9 PM" this week, "pay by Nov 14" after. Staff chase the
 * guest before then, so it's on the team's clock, named when the boat is on
 * another one ("pay by 2 PM EST").
 */
export function payByWords(at: Date, now: Date, boatTimezone: string): string {
  const days = (at.getTime() - now.getTime()) / DAY_MS;
  if (localDate(at, TEAM_TIMEZONE) === localDate(now, TEAM_TIMEZONE)) return `pay by ${clock(at, boatTimezone)}`;
  if (days < 6) return `pay by ${formatInTimeZone(at, TEAM_TIMEZONE, "EEE")} ${clock(at, boatTimezone)}`;
  return `pay by ${formatInTimeZone(at, TEAM_TIMEZONE, "MMM d")}`;
}

// ── The rule ────────────────────────────────────────────────────────────────

function leadNext(f: LeadNextFacts): Next {
  if (f.status === "NEW" && f.firstRepliedAt === null) {
    return act("REPLY", "Reply", { dueAt: replyDueAt(f.createdAt) });
  }
  if (f.status === "NEW" || f.status === "REPLIED") return act("BUILD_TRIP", "Build the trip");
  return { kind: "none" };
}

/** Owner pay still to set on an owner's boat: an admin's job; a broker waits on one. */
function ownerPayStep(f: TripNextFacts, o: NextOptions): Next | null {
  if (!f.boats.some((b) => b.ownerPayMissing)) return null;
  return o.seesOwnerPay
    ? act("SET_OWNER_PAY", "Set the owner pay")
    : wait("us", "Ask an admin for owner pay");
}

/** The boat's owner job (ownerJob) on this trip. */
function jobOf(f: Pick<TripNextFacts, "stage">, b: TripBoatNextFacts, o: Pick<NextOptions, "now" | "notConfirmedAlertHours">): OwnerJob {
  return ownerJob({ ...b, stage: f.stage }, o.now, o.notConfirmedAlertHours);
}

/**
 * The first boat whose owner's OK is a job (ownerJob, as Needs you): the
 * owner has the ball while the clock runs; then staff answer for them, or
 * offer another boat after a no. A booked trip's no is urgent (7.11).
 */
function ownerStep(f: TripNextFacts, o: NextOptions): Next | null {
  for (const b of f.boats) {
    const job = jobOf(f, b, o);
    if (job.kind === "NONE") continue;
    const ownerName = ownerShortName(b.ownerName, b.ownerIsHouse);
    const boat: NextBoat = { tripBoatId: b.tripBoatId, boatName: b.boatName, ownerName, fleet: b.ownerIsHouse };
    // KOS fleet: the real owner isn't set up, so staff call them and record it.
    const label = b.ownerIsHouse ? "Record the owner's OK" : `Answer for ${ownerName}`;
    const answer = (dueAt: Date) => act("ANSWER_FOR_OWNER", label, { dueAt, boat });
    switch (job.kind) {
      case "DECLINED":
      case "DATE_TAKEN":
        return act("OFFER_ANOTHER_BOAT", "Offer another boat", {
          dueAt: job.at,
          urgent: f.stage === "RESERVED" || f.stage === "CONFIRMED",
          boat,
        });
      case "WAITING":
        return job.shortNotice
          ? answer(job.dueAt)
          : wait("owner", `Owner · ${timeLeftWords(job.dueAt, o.now)}`, job.dueAt);
      case "NO_ANSWER":
      case "CALL":
        return answer(job.dueAt);
      case "ANSWER":
        if (b.ownerIsHouse || job.dueAt.getTime() <= o.now.getTime()) return answer(job.dueAt);
        return wait("owner", `Owner · ${timeLeftWords(job.dueAt, o.now)}`, job.dueAt);
    }
  }
  return null;
}

/**
 * A Requested trip's send when a boat's owner hasn't been asked (7.2.2): "Ask
 * Bayview and send". The quote goes now, and the owner is asked with it.
 */
function askAndSend(f: TripNextFacts, dueAt: Date | null): Next | null {
  const asks = f.boats.filter(
    (b) => !b.ownerOk && b.askedAt === null && b.declinedAt === null && ownerAskable(b)
  );
  if (asks.length === 0) return null;
  const names = [...new Set(asks.map((b) => ownerShortName(b.ownerName, b.ownerIsHouse)))];
  return act("ASK_AND_SEND", `Ask ${names.length === 1 ? names[0] : "the owners"} and send`, { dueAt });
}

/** A boat still to sail with no captain, or one who's on another trip then: due the day before. */
function captainStep(f: TripNextFacts, o: NextOptions): Next | null {
  const b = f.boats.find(
    (x) => (!x.hasCaptain || x.captainClash) && x.startsAt.getTime() > o.now.getTime()
  );
  if (!b) return null;
  return act("ASSIGN_CAPTAIN", b.hasCaptain ? "Change the captain" : "Assign a captain", {
    dueAt: new Date(b.startsAt.getTime() - CAPTAIN_DUE_HOURS * HOUR_MS),
    boat: {
      tripBoatId: b.tripBoatId,
      boatName: b.boatName,
      ownerName: ownerShortName(b.ownerName, b.ownerIsHouse),
      fleet: b.ownerIsHouse,
    },
  });
}

/**
 * A bank payment is on its way: the guest has the ball, and there's no pay link
 * to send until it lands. While it covers only part of what's left the chip
 * keeps the due date, so an overdue rest sorts by it, after the urgent rows.
 */
function clearingWait(f: TripNextFacts): Next {
  const part = f.dueDate !== null && f.clearingCents < f.balanceCents;
  return wait(
    "guest",
    "Guest · payment clearing",
    part && f.dueDate ? startOfLocalDay(f.dueDate, f.timezone) : null
  );
}

/**
 * What the guest still owes on a booked trip, or Ready. Until the due date the
 * guest has the ball: the reminder emails go by themselves (the policy's days
 * before, 3 by default, and on the day). Once it's passed, the balance link
 * is ours to send (9.3); an overdue balance usually comes first, as money
 * trouble (BALANCE_OVERDUE).
 */
function guestOwes(f: TripNextFacts, o: NextOptions): Next {
  if (f.clearingCents > 0) return clearingWait(f);
  if (f.balanceCents > 0) {
    if (!f.dueDate) return wait("guest", "Guest · balance to pay");
    const dueAt = startOfLocalDay(f.dueDate, f.timezone);
    if (diffDays(f.dueDate, localDate(o.now, f.timezone)) < 0) {
      return act("SEND_BALANCE_LINK", `Send ${firstName(f.guestName)} the pay link`, { dueAt });
    }
    return wait("guest", `Guest · balance due ${dayOf(f.dueDate)}`, dueAt);
  }
  return { kind: "ready", label: "Ready" };
}

function tripNext(f: TripNextFacts, o: NextOptions): Next {
  const has = (flag: AttentionFlag) => f.flags.includes(flag);
  const first = firstName(f.guestName);

  // Money and calendar trouble first, whatever the stage.
  if (has("REFUND_DUE")) return act("REFUND", `Refund ${formatCents(f.refundDueCents)}`, { urgent: true });
  if (has("PAID_NOT_RESERVED")) return act("MOVE_OR_REFUND", "Move or refund", { urgent: true });
  if (has("DISPUTE_OPEN")) return act("SEE_DISPUTE", "See the dispute", { urgent: true });
  if (has("PAYMENT_ON_CLOSED_TRIP")) return act("REFUND", "Refund or reopen", { urgent: true });
  // With a bank payment clearing there's no pay link to send (the guest can pay nothing
  // online until it lands): an overdue rest reads "Guest · payment clearing" below,
  // after anything more urgent.
  if (has("BALANCE_OVERDUE") && f.clearingCents <= 0) {
    return act("SEND_BALANCE_LINK", `Send ${first} the pay link`, {
      urgent: true,
      dueAt: f.dueDate ? startOfLocalDay(f.dueDate, f.timezone) : null,
    });
  }
  if (has("IMPORT_CLASH")) return act("FIX_CLASH", "Fix the calendar clash", { urgent: true });
  if (has("REFUND_NEEDS_REVIEW")) return act("REVIEW_REFUND", "Review the refund");
  if (o.seesOwnerPay && has("OWNER_PAY_DECISION")) {
    return act("DECIDE_OWNER_PAY", f.decisionOwner ? `Decide ${f.decisionOwner}'s pay` : "Decide the owner's pay");
  }

  switch (f.stage) {
    case "REQUESTED": {
      // A guest's request carries the reply promise (rule 5.3); a staff draft has no clock.
      const dueAt = f.bookedVia === "REQUEST" ? replyDueAt(f.createdAt) : null;
      if (f.totalCents <= 0) return act("PRICE", "Price the trip", { dueAt });
      return (
        ownerPayStep(f, o) ??
        ownerStep(f, o) ??
        askAndSend(f, dueAt) ??
        act("SEND_QUOTE", "Send the quote", { dueAt })
      );
    }
    case "QUOTED": {
      if (f.totalCents <= 0) return act("PRICE", "Price the trip");
      const step = ownerPayStep(f, o) ?? ownerStep(f, o);
      if (step) return step;
      if (f.clearingCents > 0) return wait("guest", "Guest · payment clearing");
      const hold = f.holdExpiresAt;
      if (hold && hold.getTime() > o.now.getTime()) {
        // The last 12 hours of the hold (HOLD_EXPIRING): a nudge, as Needs you offers.
        if (has("HOLD_EXPIRING")) return act("NUDGE", `Nudge ${first}`, { dueAt: hold });
        return wait("guest", `Guest · ${payByWords(hold, o.now, f.timezone)}`, hold);
      }
      return act("SEND_QUOTE_AGAIN", "Send the quote again", { dueAt: hold });
    }
    case "RESERVED":
    case "CONFIRMED":
      return ownerStep(f, o) ?? ownerPayStep(f, o) ?? captainStep(f, o) ?? guestOwes(f, o);
    case "COMPLETED":
      // Still overdue here means a bank payment is clearing (else the pay link came first, above).
      return ownerPayStep(f, o) ?? (has("BALANCE_OVERDUE") ? clearingWait(f) : { kind: "none" });
    case "LOST":
    case "CANCELLED":
      return { kind: "none" };
  }
}

/** The Next cell for a lead or a trip. */
export function nextFor(f: LeadNextFacts | TripNextFacts, o: NextOptions): Next {
  return f.kind === "lead" ? leadNext(f) : tripNext(f, o);
}

/**
 * Whether the row is waiting on this party (the Waiting-on filter):
 * - Us: every gold verb, and a broker's wait on an admin
 * - Owner: the owner's countdown, and a trip still without an owner's OK
 *   whose time ran out (Answer for {owner}), so it matches Needs you's "Waiting
 *   on owners"
 * - Guest: the guest's countdown
 */
export function waitsOn(next: Next, party: WaitingOn): boolean {
  if (next.kind === "do") {
    return party === "us" || (party === "owner" && next.verb === "ANSWER_FOR_OWNER" && next.boat?.fleet === false);
  }
  if (next.kind === "wait") return next.party === party;
  return false;
}

/**
 * A trip with an owner's boat still waiting on the owner's answer (awaitsOwner:
 * asked, overdue, or never asked), whatever its Next says (money trouble or
 * owner pay may come first). The Waiting-on Owner filter reads this, so it
 * lists one row per trip that Needs you's "Waiting on owners" counts.
 */
export function awaitsOwnerOk(f: Pick<TripNextFacts, "stage" | "boats">, o: Pick<NextOptions, "now" | "notConfirmedAlertHours">): boolean {
  return f.boats.some((b) => awaitsOwner(jobOf(f, b, o), b.ownerIsHouse));
}

/** How a row sorts in the Open lanes: trouble first, then the soonest deadline, then the trip date. */
interface NextOrderFacts {
  next: Next;
  /** The trip's first start, or the date a lead asked for. */
  firstDate: Date | null;
  createdAt: Date;
}

function deadlineOf(next: Next): number {
  if (next.kind === "do" && next.urgent) return Number.NEGATIVE_INFINITY;
  if ((next.kind === "do" || next.kind === "wait") && next.dueAt) return next.dueAt.getTime();
  return Number.POSITIVE_INFINITY;
}

/**
 * The Open lanes' order (9.2: "sorted by the next deadline"): urgent trouble,
 * then by deadline (an overdue one first), then the rest by trip date, the
 * nearest first; a tie goes to the newest.
 */
export function compareByNext(a: NextOrderFacts, b: NextOrderFacts): number {
  const da = deadlineOf(a.next);
  const db = deadlineOf(b.next);
  if (da !== db) return da < db ? -1 : 1;
  const fa = a.firstDate?.getTime() ?? Number.POSITIVE_INFINITY;
  const fb = b.firstDate?.getTime() ?? Number.POSITIVE_INFINITY;
  if (fa !== fb) return fa < fb ? -1 : 1;
  return b.createdAt.getTime() - a.createdAt.getTime();
}
