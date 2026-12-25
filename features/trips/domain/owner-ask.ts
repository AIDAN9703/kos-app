import { formatInTimeZone } from "date-fns-tz";
import {
  addDays,
  atLocalMinutes,
  localDate,
  minutesAfterLocalMidnight,
} from "@/shared/domain/local-time";
import { RULES } from "@/shared/domain/policy";
import {
  BOOKED_STAGES,
  type BlockKind,
  type OwnerAnswerVia,
  type OwnerDeclineReason,
  type TripStage,
} from "@/shared/domain/values";
import { awayZone, withZone, zoneLabel } from "@/shared/domain/zone";

/**
 * Owner confirmation (PORTALS 7): who can be asked, the answer window, quiet
 * hours, short notice, the hold, and what each viewer reads. Pure: the
 * clock and the time zone come in.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * The words for a boat whose owner nobody can ask by link: a KOS fleet boat,
 * whose real owner isn't set up on KOS yet. Staff call them and record the OK.
 */
export const OWNER_NOT_SET_UP = "Owner not set up: call them and record their OK";

/**
 * Every boat's owner confirms each booking (Luke's B33): nothing is recorded
 * on its own. A boat still on the trip with no yes needs one.
 */
export function needsOwnerYes(b: { ownerConfirmedAt: Date | null; removedAt: Date | null }): boolean {
  return b.removedAt === null && b.ownerConfirmedAt === null;
}

/** A boat whose owner can be asked by link and in the portal: any but KOS fleet (OWNER_NOT_SET_UP). */
export function ownerAskable(b: { ownerIsHouse: boolean }): boolean {
  return !b.ownerIsHouse;
}

/**
 * The guest may pay before the owner answers (Luke's B36), but not for a boat
 * whose owner already said no: staff offer another boat first. Only the first
 * payment waits: a booked trip keeps taking the balance. The guest's words,
 * or null when paying is fine.
 */
export function ownerPayLock(
  boats: readonly { ownerDeclinedAt: Date | null; removedAt: Date | null }[],
  receivedCents: number
): string | null {
  if (receivedCents > 0) return null;
  return boats.some((b) => b.removedAt === null && b.ownerDeclinedAt !== null)
    ? "The boat can't make this date. We're finding you options."
    : null;
}

/** How long the owner has, by how soon the trip starts (7.4). */
export function answerWindowHours(untilStartMs: number, baseHours: number): number {
  if (untilStartMs > RULES.ownerAnswerFarDays * DAY_MS) return baseHours;
  if (untilStartMs >= RULES.ownerAnswerNearWithinHours * HOUR_MS) return RULES.ownerAnswerMidHours;
  return RULES.ownerAnswerNearHours;
}

/** Texts to owners go only from 8 AM to 9 PM on the boat's clock (7.4). */
export function inQuietHours(at: Date, timezone: string): boolean {
  const minutes = minutesAfterLocalMidnight(at, timezone);
  return minutes < RULES.ownerTextFromHour * 60 || minutes >= RULES.ownerTextUntilHour * 60;
}

/** The next 8 AM on the boat's clock (today's when it's before 8, else tomorrow's). */
export function quietHoursEnd(at: Date, timezone: string): Date {
  const today = localDate(at, timezone);
  const from = RULES.ownerTextFromHour * 60;
  const day = minutesAfterLocalMidnight(at, timezone) < from ? today : addDays(today, 1);
  return atLocalMinutes(day, from, timezone);
}

/** The latest an answer can be due: 3 hours before the start. */
export function answerCap(startsAt: Date): Date {
  return new Date(startsAt.getTime() - RULES.ownerAnswerCapHours * HOUR_MS);
}

export type OwnerAskPlan =
  /** Under 3 hours to the start: nothing goes by link; staff call (7.4). */
  | { kind: "CALL" }
  | {
      kind: "ASK";
      /** When the clock starts: now, or 8 AM for an ask made in quiet hours. */
      windowStartsAt: Date;
      dueAt: Date;
      /** The reminder, halfway through the window (7.8). */
      remindAt: Date;
      /** The date is held to the deadline plus 2 hours (7.5). */
      holdUntil: Date;
      /** Short notice: email and text at once, quiet hours or not, and staff alerted. */
      urgent: boolean;
    };

/**
 * When an ask made now is due, and how it goes (7.4):
 * - the window shrinks as the trip gets closer (answerWindowHours)
 * - it never ends later than 3 hours before the start
 * - made in quiet hours, its window starts at 8 AM (the email still goes at once)
 * - unless starting at 8 AM would run past the cap: then it's urgent, due at the cap
 */
export function planOwnerAsk(i: {
  now: Date;
  startsAt: Date;
  timezone: string;
  baseHours: number;
}): OwnerAskPlan {
  const cap = answerCap(i.startsAt);
  if (i.now.getTime() >= cap.getTime()) return { kind: "CALL" };
  const windowMs = answerWindowHours(i.startsAt.getTime() - i.now.getTime(), i.baseHours) * HOUR_MS;
  let windowStartsAt = i.now;
  let urgent = false;
  if (inQuietHours(i.now, i.timezone)) {
    const eight = quietHoursEnd(i.now, i.timezone);
    if (eight.getTime() + windowMs > cap.getTime()) urgent = true;
    else windowStartsAt = eight;
  }
  const dueAt = new Date(
    urgent ? cap.getTime() : Math.min(windowStartsAt.getTime() + windowMs, cap.getTime())
  );
  return {
    kind: "ASK",
    windowStartsAt,
    dueAt,
    remindAt: halfway(windowStartsAt, dueAt),
    holdUntil: new Date(dueAt.getTime() + RULES.ownerHoldGraceHours * HOUR_MS),
    urgent,
  };
}

function halfway(from: Date, to: Date): Date {
  return new Date(from.getTime() + Math.max(0, to.getTime() - from.getTime()) / 2);
}

/**
 * An ask's schedule worked out again from what's stored (owner_asked_at and
 * owner_answer_due_at), for the job: when its window started, the reminder,
 * and whether it was urgent. The window's start and urgency depend only on
 * when it was asked and the start; the deadline is the stored one, so a later
 * change to the setting moves nothing.
 */
export function askSchedule(a: {
  askedAt: Date;
  dueAt: Date;
  startsAt: Date;
  timezone: string;
}): { windowStartsAt: Date; remindAt: Date; urgent: boolean } {
  const plan = planOwnerAsk({
    now: a.askedAt,
    startsAt: a.startsAt,
    timezone: a.timezone,
    baseHours: RULES.ownerAnswerMidHours,
  });
  const planned = plan.kind === "ASK" ? plan.windowStartsAt : a.askedAt;
  const windowStartsAt = planned.getTime() < a.dueAt.getTime() ? planned : a.askedAt;
  return {
    windowStartsAt,
    remindAt: halfway(windowStartsAt, a.dueAt),
    urgent: plan.kind === "ASK" && plan.urgent,
  };
}

/** May a text to the owner go now? Short notice overrides quiet hours. */
export function ownerTextAllowed(now: Date, timezone: string, urgent: boolean): boolean {
  return urgent || !inQuietHours(now, timezone);
}

/** Where an owner's answer stands, for every viewer. */
export type OwnerAnswerState = "NOT_ASKED" | "WAITING" | "LATE" | "YES" | "NO";

export function ownerAnswerState(
  b: {
    ownerAnswerDueAt: Date | null;
    ownerConfirmedAt: Date | null;
    ownerDeclinedAt: Date | null;
  },
  now: Date
): OwnerAnswerState {
  if (b.ownerConfirmedAt) return "YES";
  if (b.ownerDeclinedAt) return "NO";
  if (!b.ownerAnswerDueAt) return "NOT_ASKED";
  return now.getTime() >= b.ownerAnswerDueAt.getTime() ? "LATE" : "WAITING";
}

/**
 * The owner is part of this charter: they were asked or answered, or it was
 * booked (and maybe cancelled since). Only then does their portal show the
 * guest's contact and price (A2). The owner's charter list
 * (listOwnerTripBoats) uses the same rule, leaving out Lost trips.
 */
export function ownerOnCharter(b: {
  stage: TripStage;
  ownerAskedAt: Date | null;
  ownerAnsweredVia: OwnerAnswerVia | null;
}): boolean {
  return (
    BOOKED_STAGES.includes(b.stage) ||
    b.stage === "CANCELLED" ||
    b.ownerAskedAt !== null ||
    b.ownerAnsweredVia !== null
  );
}

/** The reason chips, as the owner reads them (9.11). */
export const DECLINE_REASON_LABELS: Record<OwnerDeclineReason, string> = {
  BOOKED_ELSEWHERE: "Booked elsewhere",
  OWNER_USE: "Using it myself",
  MAINTENANCE: "Maintenance",
  PRICE: "Not at this price",
  OTHER: "Other",
};

/** The same reasons as staff read them: "Bayview can't do KOS-1055 · Owner using it". */
export const DECLINE_REASON_STAFF: Record<OwnerDeclineReason, string> = {
  ...DECLINE_REASON_LABELS,
  OWNER_USE: "Owner using it",
};

/** The block a no adds for its slot (7.7), when the owner keeps the tick. */
const DECLINE_BLOCK: Record<OwnerDeclineReason, BlockKind | null> = {
  BOOKED_ELSEWHERE: "BLOCK",
  OWNER_USE: "OWNER_USE",
  MAINTENANCE: "MAINTENANCE",
  PRICE: null,
  OTHER: null,
};

export function declineBlockKind(reason: OwnerDeclineReason): BlockKind | null {
  return DECLINE_BLOCK[reason];
}

/** "Block these dates on my calendar" starts ticked for the first three reasons. */
export function blocksByDefault(reason: OwnerDeclineReason): boolean {
  return DECLINE_BLOCK[reason] !== null;
}

/** "said yes by link", "Ana recorded it by phone": how an answer came. */
export const ANSWER_VIA_WORDS: Record<OwnerAnswerVia, string> = {
  LINK: "by link",
  PORTAL: "in the portal",
  PHONE: "by phone",
  TEXT: "by text",
  AUTO: "automatically",
};

/** "11 AM", "11:30 AM". */
function clock(at: Date, timezone: string): string {
  return formatInTimeZone(at, timezone, formatInTimeZone(at, timezone, "mm") === "00" ? "h a" : "h:mm a");
}

/**
 * "Sat Nov 28, 11 AM–3 PM", on the boat's clock: the short time a text or a
 * team alert carries. It names the zone when the boat's clock isn't the team's
 * ("11 AM–3 PM AST"); `zone` always names it, for an owner, who may be anywhere.
 */
export function textWhen(
  startsAt: Date,
  endsAt: Date,
  timezone: string,
  opts: { zone?: boolean } = {}
): string {
  const zone = opts.zone ? zoneLabel(endsAt, timezone) : awayZone(endsAt, timezone);
  const when = `${formatInTimeZone(startsAt, timezone, "EEE MMM d")}, ${clock(startsAt, timezone)}–${clock(endsAt, timezone)}`;
  return zone ? `${when} ${zone}` : when;
}

/** "Fri 2:15 PM EST": the deadline as the owner reads it, on the boat's clock. */
export function answerByWords(dueAt: Date, timezone: string): string {
  return withZone(dueAt, timezone, "EEE h:mm a");
}

/** "was Sat Nov 7, 10 AM–2 PM EST, now Sat Nov 7, 1 PM–5 PM EST" for the owner when the time moved, else null. */
export function changedWords(
  before: { startsAt: Date; endsAt: Date },
  after: { startsAt: Date; endsAt: Date },
  timezone: string
): string | null {
  if (
    before.startsAt.getTime() === after.startsAt.getTime() &&
    before.endsAt.getTime() === after.endsAt.getTime()
  ) {
    return null;
  }
  const when = (at: { startsAt: Date; endsAt: Date }) =>
    textWhen(at.startsAt, at.endsAt, timezone, { zone: true });
  return `was ${when(before)}, now ${when(after)}`;
}
