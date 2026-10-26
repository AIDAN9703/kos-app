import { formatInTimeZone } from "date-fns-tz";
import { replyDueAt } from "@/features/inquiries/domain/inquiry-status";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { firstName, ownerOkDue } from "@/features/reports/domain/needs-you";
import type { AttentionFlag } from "@/features/trips/domain/attention";
import { diffDays, localDate, startOfLocalDay, type LocalDate } from "@/shared/domain/local-time";
import type { BookedVia, InquiryStatus, TripStage } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";

/**
 * Who has the ball, and by when (PORTALS 9.2's Next column): the one rule
 * behind a row's gold verb or its countdown chip, the Waiting-on filter and
 * the Open lane's order. Pure and client-safe.
 *
 * - **do**: the ball is with us. One gold verb, often with a name in it
 *   ("Send Ben the balance link").
 * - **wait**: someone else has it, with when it's due: "Owner · 18h left",
 *   "Guest · hold ends 9 PM". A broker waits on an admin for owner pay.
 * - **ready**: booked, paid in full, every boat has its OK and a captain.
 * - **none**: nothing left to do (Done, Closed).
 *
 * Until wave 4 asks owners on its own, an owner's OK is due the
 * not-confirmed window before the boat starts (the same moment Needs you
 * uses). Before that the owner has the ball; after it, staff step in with
 * Answer for {owner}. KOS fleet boats are staff's own job.
 */

export type Party = "us" | "owner" | "guest";
export const WAITING_ON = ["us", "owner", "guest"] as const;
export type WaitingOn = (typeof WAITING_ON)[number];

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
  | "ANSWER_FOR_OWNER"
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

export interface LeadNextFacts {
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
  /** An owner's boat with no owner pay set (a KOS fleet boat never has any). */
  ownerPayMissing: boolean;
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
  /** The policy's balance reminder: inside this many days of the due date, staff send the link. */
  balanceReminderDays: number;
  /** Admins. A broker never sees owner pay (section 9), so its steps read as an admin's job. */
  seesOwnerPay: boolean;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A captain is due the day before (the captain's trip-tomorrow notice). */
const CAPTAIN_DUE_HOURS = 24;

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

/** "9 PM", or "9:30 PM". */
function clock(at: Date, timezone: string): string {
  return formatInTimeZone(at, timezone, formatInTimeZone(at, timezone, "mm") === "00" ? "h a" : "h:mm a");
}

/** "Nov 14" for a calendar date. */
function dayOf(d: LocalDate): string {
  return formatInTimeZone(new Date(`${d}T12:00:00Z`), "UTC", "MMM d");
}

/**
 * Time left until a deadline: "45m left", "18h left" inside two days,
 * "5d left" inside two weeks, then "by Nov 28". "Overdue" once it's passed.
 */
export function timeLeftWords(dueAt: Date, now: Date, timezone: string): string {
  const ms = dueAt.getTime() - now.getTime();
  if (ms <= 0) return "overdue";
  if (ms < HOUR_MS) return `${Math.max(1, Math.floor(ms / MINUTE_MS))}m left`;
  if (ms < 2 * DAY_MS) return `${Math.floor(ms / HOUR_MS)}h left`;
  if (ms < 14 * DAY_MS) return `${Math.floor(ms / DAY_MS)}d left`;
  return `by ${formatInTimeZone(dueAt, timezone, "MMM d")}`;
}

/** "hold ends 9 PM" today, "hold ends Fri 9 PM" this week, "hold ends Nov 14" after. */
export function holdEndsWords(at: Date, now: Date, timezone: string): string {
  const days = (at.getTime() - now.getTime()) / DAY_MS;
  if (localDate(at, timezone) === localDate(now, timezone)) return `hold ends ${clock(at, timezone)}`;
  if (days < 6) return `hold ends ${formatInTimeZone(at, timezone, "EEE")} ${clock(at, timezone)}`;
  return `hold ends ${formatInTimeZone(at, timezone, "MMM d")}`;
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

/**
 * The first boat whose owner's OK is a job now (ownerOkDue, as Needs you):
 * the owner has the ball until it's due, then staff answer for them. A KOS
 * fleet boat is staff's own job from the start.
 */
function ownerStep(f: TripNextFacts, o: NextOptions): Next | null {
  for (const b of f.boats) {
    if (b.ownerOk) continue;
    if (!ownerOkDue({ stage: f.stage, isHouse: b.ownerIsHouse, startsAt: b.startsAt }, o.now, o.notConfirmedAlertHours)) {
      continue;
    }
    const ownerName = ownerShortName(b.ownerName, b.ownerIsHouse);
    const boat: NextBoat = { tripBoatId: b.tripBoatId, boatName: b.boatName, ownerName, fleet: b.ownerIsHouse };
    const dueAt = new Date(b.startsAt.getTime() - o.notConfirmedAlertHours * HOUR_MS);
    if (b.ownerIsHouse || dueAt.getTime() <= o.now.getTime()) {
      return act("ANSWER_FOR_OWNER", `Answer for ${ownerName}`, { dueAt, boat });
    }
    return wait("owner", `Owner · ${timeLeftWords(dueAt, o.now, f.timezone)}`, dueAt);
  }
  return null;
}

/** A boat still to sail with no captain: due the day before. */
function captainStep(f: TripNextFacts, o: NextOptions): Next | null {
  const b = f.boats.find((x) => !x.hasCaptain && x.startsAt.getTime() > o.now.getTime());
  if (!b) return null;
  return act("ASSIGN_CAPTAIN", "Assign a captain", {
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
 * What the guest still owes on a booked trip, or Ready. Inside the balance
 * reminder window the ball is ours (9.3: send the balance link); before it,
 * the guest has it.
 */
function guestOwes(f: TripNextFacts, o: NextOptions): Next {
  if (f.clearingCents > 0) return wait("guest", "Guest · payment clearing");
  if (f.balanceCents > 0) {
    if (!f.dueDate) return wait("guest", "Guest · balance to pay");
    const dueAt = startOfLocalDay(f.dueDate, f.timezone);
    if (diffDays(f.dueDate, localDate(o.now, f.timezone)) <= o.balanceReminderDays) {
      return act("SEND_BALANCE_LINK", `Send ${firstName(f.guestName)} the balance link`, { dueAt });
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
  if (has("BALANCE_OVERDUE")) {
    return act("SEND_BALANCE_LINK", `Send ${first} the balance link`, {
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
      return ownerPayStep(f, o) ?? act("SEND_QUOTE", "Send the quote", { dueAt });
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
        return wait("guest", `Guest · ${holdEndsWords(hold, o.now, f.timezone)}`, hold);
      }
      return act("SEND_QUOTE_AGAIN", "Send the quote again", { dueAt: hold });
    }
    case "RESERVED":
    case "CONFIRMED":
      return ownerStep(f, o) ?? ownerPayStep(f, o) ?? captainStep(f, o) ?? guestOwes(f, o);
    case "COMPLETED":
      return ownerPayStep(f, o) ?? { kind: "none" };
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
 *   whose time ran out (Answer for {owner}), so it matches Today's "Waiting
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
 * A trip with an owner's boat whose OK is a job now and not in (ownerOkDue),
 * whatever its Next says (money trouble or owner pay may come first). The
 * Waiting-on Owner filter reads this, so it lists one row per trip that
 * Today's "Waiting on owners" counts.
 */
export function awaitsOwnerOk(f: TripNextFacts, o: Pick<NextOptions, "now" | "notConfirmedAlertHours">): boolean {
  return f.boats.some(
    (b) =>
      !b.ownerOk &&
      !b.ownerIsHouse &&
      ownerOkDue({ stage: f.stage, isHouse: false, startsAt: b.startsAt }, o.now, o.notConfirmedAlertHours)
  );
}

/** How a row sorts in the Open lanes: trouble first, then the soonest deadline, then the trip date. */
export interface NextOrderFacts {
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
