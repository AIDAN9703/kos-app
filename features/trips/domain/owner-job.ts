import { formatInTimeZone } from "date-fns-tz";
import { localDate } from "@/shared/domain/local-time";
import {
  OPEN_STAGES,
  type OwnerAnswerVia,
  type OwnerApproval,
  type OwnerDeclineReason,
  type TripStage,
} from "@/shared/domain/values";
import {
  ANSWER_VIA_WORDS,
  DECLINE_REASON_STAFF,
  answerByWords,
  answerCap,
  ownerAskMode,
} from "./owner-ask";

/**
 * Where a boat's owner OK stands as staff's job (PORTALS 7.7–7.10): the one
 * rule behind the trip page's owner line and gold button, Trips' Next column
 * and Waiting on filter, Today's Waiting on owners, Needs you and the owner
 * face's Waiting on them. Pure: the clock comes in.
 *
 * - While an ask's clock runs, the owner has the ball (Owner · 18h left), and
 *   nothing reaches Needs you unless the ask was short notice.
 * - No answer by the deadline, a no, or a late yes that found the date taken
 *   are staff's: Answer for, Offer another boat.
 * - Under 3 hours to the start with no ask out, nothing goes by link: call.
 * - KOS fleet and pre-approved boats get their OK on their own when the trip
 *   is booked. One still missing it inside the not-confirmed window (a trip
 *   booked before wave 4) is staff's to record, as is an Ask boat quoted or
 *   booked without an ask.
 */

const HOUR_MS = 3_600_000;
const BOOKED: readonly TripStage[] = ["RESERVED", "CONFIRMED"];

export interface OwnerJobFacts {
  stage: TripStage;
  ownerIsHouse: boolean;
  ownerApproval: OwnerApproval;
  startsAt: Date;
  removedAt?: Date | null;
  ownerOk: boolean;
  askedAt: Date | null;
  dueAt: Date | null;
  declinedAt: Date | null;
  declineReason: OwnerDeclineReason | null;
  /** The newest trip.owner_date_taken on this trip boat: a late yes that found the date taken. */
  dateTakenAt: Date | null;
}

export type OwnerJob =
  | { kind: "NONE" }
  /** Asked, the clock runs. Short notice: due at the cap (7.4), so staff are told at once. */
  | { kind: "WAITING"; dueAt: Date; shortNotice: boolean }
  | { kind: "NO_ANSWER"; dueAt: Date }
  | { kind: "DECLINED"; at: Date; reason: OwnerDeclineReason | null }
  | { kind: "DATE_TAKEN"; at: Date }
  /** Under 3 hours to go with no ask out: call the owner (7.4). `dueAt` is the start. */
  | { kind: "CALL"; dueAt: Date }
  /** No ask out (a fleet or pre-approved boat booked before wave 4, or an Ask boat never asked): staff record it. */
  | { kind: "ANSWER"; dueAt: Date };

export type OwnerJobKind = OwnerJob["kind"];

const NONE: OwnerJob = { kind: "NONE" };

export function ownerJob(b: OwnerJobFacts, now: Date, notConfirmedAlertHours: number): OwnerJob {
  if (b.removedAt || !OPEN_STAGES.includes(b.stage) || b.startsAt.getTime() <= now.getTime())
    return NONE;
  if (b.ownerOk) return NONE;
  if (b.declinedAt) return { kind: "DECLINED", at: b.declinedAt, reason: b.declineReason };
  if (b.askedAt && b.dateTakenAt && b.dateTakenAt.getTime() >= b.askedAt.getTime()) {
    return { kind: "DATE_TAKEN", at: b.dateTakenAt };
  }
  if (b.dueAt) {
    if (now.getTime() >= b.dueAt.getTime()) return { kind: "NO_ANSWER", dueAt: b.dueAt };
    return {
      kind: "WAITING",
      dueAt: b.dueAt,
      shortNotice: b.dueAt.getTime() >= answerCap(b.startsAt).getTime(),
    };
  }
  const windowStart = new Date(b.startsAt.getTime() - notConfirmedAlertHours * HOUR_MS);
  if (ownerAskMode(b) === "ASK") {
    if (now.getTime() >= answerCap(b.startsAt).getTime())
      return { kind: "CALL", dueAt: b.startsAt };
    // A Requested trip not asked yet: staff send it (Ask {owner} and send), or set owner pay first.
    return b.stage === "REQUESTED" ? NONE : { kind: "ANSWER", dueAt: windowStart };
  }
  return BOOKED.includes(b.stage) && now.getTime() >= windowStart.getTime()
    ? { kind: "ANSWER", dueAt: windowStart }
    : NONE;
}

/** An owner's boat still waiting on the owner's answer: Trips' Waiting on Owner and Today's count. */
export function awaitsOwner(job: Pick<OwnerJob, "kind">, ownerIsHouse: boolean): boolean {
  return (
    !ownerIsHouse && (job.kind === "WAITING" || job.kind === "NO_ANSWER" || job.kind === "ANSWER")
  );
}

/** The jobs staff answer for the owner on (Answer for {owner}). */
export function answersForOwner(job: Pick<OwnerJob, "kind">): boolean {
  return (
    job.kind === "WAITING" ||
    job.kind === "NO_ANSWER" ||
    job.kind === "ANSWER" ||
    job.kind === "CALL"
  );
}

/** The jobs whose way on is another boat (Offer another boat). */
export function needsAnotherBoat(job: Pick<OwnerJob, "kind">): boolean {
  return job.kind === "DECLINED" || job.kind === "DATE_TAKEN";
}

/**
 * A fresh link can go while an answer is owed: never to KOS fleet, nor under
 * 3 hours to go, nor after a no (Change pay asks again) or once the date was
 * taken (another boat is the way on).
 */
export function canAskAgain(job: Pick<OwnerJob, "kind">, ownerIsHouse: boolean): boolean {
  return (
    !ownerIsHouse && (job.kind === "WAITING" || job.kind === "NO_ANSWER" || job.kind === "ANSWER")
  );
}

/** "40 min", "3h", "2 days": how long ago, for the owner line. */
export function agoWords(at: Date, now: Date): string {
  const minutes = Math.max(1, Math.round((now.getTime() - at.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.round(hours / 24);
  return `${days} days`;
}

/** "6:00 PM" today on the boat's clock, else "Fri 2:15 PM". */
function byWords(at: Date, now: Date, timezone: string): string {
  return localDate(at, timezone) === localDate(now, timezone)
    ? formatInTimeZone(at, timezone, "h:mm a")
    : answerByWords(at, timezone);
}

/** "booked elsewhere", "not at this price": a reason inside a sentence. */
export function declineWords(reason: OwnerDeclineReason | null): string | null {
  if (!reason || reason === "OTHER") return null;
  const w = DECLINE_REASON_STAFF[reason];
  return w.charAt(0).toLowerCase() + w.slice(1);
}

export type OwnerLineTone = "ok" | "wait" | "late" | "no" | "muted";

export interface OwnerLineFacts {
  job: OwnerJob;
  ownerIsHouse: boolean;
  ownerApproval: OwnerApproval;
  ownerConfirmedAt: Date | null;
  ownerAnsweredVia: OwnerAnswerVia | null;
  /** Who recorded a phone or text answer: "Ana". The line leaves it to the timeline. */
  confirmedBy: string | null;
  /** When a pre-approved owner was told (owner_asked_at is set when they are). */
  askedAt: Date | null;
  /** The date's hold on a Requested trip: "date held until 8:00 PM". */
  holdExpiresAt: Date | null;
  /** The trip is open, the boat on it, and it hasn't started: an answer can still come. */
  open: boolean;
  now: Date;
  timezone: string;
}

/**
 * The owner line's words (PORTALS 9.3): "Said yes by link · Sun, Oct 18",
 * "Asked 40 min ago · answer by 6:00 PM", "No answer by 6:00 PM · date held
 * until 8:00 PM", "Said no: not at this price", "KOS fleet · no OK needed",
 * "Pre-approved · told Mon, Oct 19". The tone colours it.
 */
export function ownerLineWords(f: OwnerLineFacts): { text: string; tone: OwnerLineTone } {
  // A day as the trip page says it ("Tue, Oct 27", the year only when it isn't this one); who
  // recorded a phone or text yes is on the timeline.
  const year = (d: Date) => formatInTimeZone(d, f.timezone, "yyyy");
  const day = (d: Date) =>
    formatInTimeZone(d, f.timezone, year(d) === year(f.now) ? "EEE, MMM d" : "EEE, MMM d, yyyy");
  if (f.ownerConfirmedAt) {
    const via = f.ownerAnsweredVia;
    if (via === "AUTO") {
      if (f.ownerIsHouse) return { text: "KOS fleet · no OK needed", tone: "muted" };
      return {
        text: f.askedAt ? `Pre-approved · told ${day(f.askedAt)}` : "Pre-approved",
        tone: "ok",
      };
    }
    return {
      text: via
        ? `Said yes ${ANSWER_VIA_WORDS[via]} · ${day(f.ownerConfirmedAt)}`
        : `Said yes · ${day(f.ownerConfirmedAt)}`,
      tone: "ok",
    };
  }
  const job = f.job;
  switch (job.kind) {
    case "WAITING": {
      const asked = f.askedAt ? `Asked ${agoWords(f.askedAt, f.now)} ago` : "Asked";
      return {
        text: `${asked} · answer by ${byWords(job.dueAt, f.now, f.timezone)}`,
        tone: job.shortNotice ? "late" : "wait",
      };
    }
    case "NO_ANSWER": {
      const held =
        f.holdExpiresAt && f.holdExpiresAt.getTime() > f.now.getTime()
          ? ` · date held until ${byWords(f.holdExpiresAt, f.now, f.timezone)}`
          : "";
      return { text: `No answer by ${byWords(job.dueAt, f.now, f.timezone)}${held}`, tone: "late" };
    }
    case "DECLINED": {
      const why = declineWords(job.reason);
      return { text: why ? `Said no: ${why}` : "Said no", tone: "no" };
    }
    case "DATE_TAKEN":
      return { text: "Said yes too late · the date was taken", tone: "no" };
    case "CALL":
      return { text: "Starts within 3 hours · call them", tone: "late" };
    case "ANSWER":
      return {
        text: f.ownerIsHouse ? "KOS fleet · no OK recorded" : "Not asked yet",
        tone: "wait",
      };
    case "NONE":
      if (f.ownerIsHouse) return { text: "KOS fleet · no OK needed", tone: "muted" };
      if (!f.open) return { text: "No OK recorded", tone: "muted" };
      if (f.ownerApproval === "PRE_APPROVED")
        return { text: "Pre-approved · told when it's booked", tone: "muted" };
      return { text: "Asks the owner · not asked yet", tone: "muted" };
  }
}
