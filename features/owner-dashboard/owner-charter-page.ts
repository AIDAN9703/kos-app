import { formatInTimeZone } from "date-fns-tz";
import type { OwnerCharterView } from "@/features/trips/owner-answer.types";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { addDays, localDate } from "@/shared/domain/local-time";
import { withZone } from "@/shared/domain/zone";
import type { ChipTone } from "./owner-presentation";
import type { LastPayout } from "./payout-words";

/**
 * The owner's charter page and answer link (PORTALS 9.10–9.11): the status
 * line, the answer states and the owner-safe "What happened". Pure,
 * client-safe.
 */

/**
 * "Sat, Nov 28 · 11:00 AM–3:00 PM EST" on the boat's clock (a multi-day charter
 * shows both days). With `now`, a day in another year carries its year.
 */
export function charterWhen(
  v: { startsAt: Date; endsAt: Date; timezone: string },
  now?: Date
): string {
  const yearOf = (d: Date) => formatInTimeZone(d, v.timezone, "yyyy");
  const year = now !== undefined && yearOf(v.startsAt) !== yearOf(now);
  return formatBoatWhen(v.startsAt, v.endsAt, v.timezone, { year, zone: true, tight: true });
}

/** "8 guests · Anniversary". */
export function charterParty(v: { guestCount: number; occasion: string | null }): string {
  return [`${v.guestCount} ${v.guestCount === 1 ? "guest" : "guests"}`, v.occasion]
    .filter(Boolean)
    .join(" · ");
}

/** The request can still be answered: asked, no yes or no yet, and the charter still open. */
export function canAnswer(v: Pick<OwnerCharterView, "answer" | "closed">): boolean {
  return !v.closed && (v.answer.state === "WAITING" || v.answer.state === "LATE");
}

/**
 * What an ask means for the booking, under the request (Luke's B36): the
 * guest may pay before the owner answers, and KOS confirms it after their yes.
 */
export function askNote(booked: boolean): string {
  return booked
    ? "The guest has paid. KOS confirms the booking once you say yes."
    : "Not booked yet: the guest hasn't paid.";
}

/** Waiting on you (Overview) and Requests (Charters): the asks still to answer. */
export function waitingOnYou<T extends Pick<OwnerCharterView, "answer" | "closed">>(
  views: T[]
): T[] {
  return views.filter(canAnswer);
}

/** "Answer by tomorrow 2:15 PM EST", "Answer by today 6:00 PM EST", "Answer by Fri 2:15 PM EST". */
export function answerByLine(dueAt: Date, timezone: string, now: Date): string {
  const day = localDate(dueAt, timezone);
  const today = localDate(now, timezone);
  const time = withZone(dueAt, timezone, "h:mm a");
  if (day === today) return `Answer by today ${time}`;
  if (day === addDays(today, 1)) return `Answer by tomorrow ${time}`;
  return `Answer by ${formatInTimeZone(dueAt, timezone, "EEE")} ${time}`;
}

export interface StatusLine {
  text: string;
  tone: ChipTone;
  /** Show Yes, I can and Can't do it under it. */
  answer: boolean;
}

/**
 * The charter page's status line, one sentence (9.11). `deciding`: KOS is
 * settling the owner's share. With `now`, a booked charter that's over reads
 * Completed, as the Charters list's chip does, unless the owner said they
 * can't do it: their boat didn't sail it, so it still says KOS is on it.
 */
export function charterStatusLine(
  v: OwnerCharterView,
  o: { deciding?: boolean; now?: Date } = {}
): StatusLine {
  const a = v.answer;
  if (v.stage === "CANCELLED") {
    return {
      text: o.deciding ? "Cancelled · KOS is settling your share" : "Cancelled",
      tone: "destructive",
      answer: false,
    };
  }
  const over = o.now !== undefined && a.state !== "NO" && v.endsAt.getTime() < o.now.getTime();
  if (v.stage === "COMPLETED" || ((v.stage === "CONFIRMED" || v.stage === "RESERVED") && over)) {
    return { text: "Completed", tone: "muted", answer: false };
  }
  if (v.stage === "CONFIRMED")
    return { text: "Confirmed: guest paid, captain assigned", tone: "success", answer: false };
  if (v.stage === "RESERVED") {
    if (a.state === "NO")
      return { text: "You said you can't do it. KOS is on it.", tone: "warning", answer: false };
    if (a.state === "WAITING" || a.state === "LATE") {
      return {
        text: `The guest paid · waiting on your answer${a.state === "WAITING" && a.answerBy ? ` · by ${a.answerBy}` : ""}`,
        tone: "warning",
        answer: true,
      };
    }
    return { text: "Booked: the guest paid to hold the date", tone: "info", answer: false };
  }
  if (v.stage === "LOST" || v.closed) {
    return { text: "This request is closed", tone: "muted", answer: false };
  }
  switch (a.state) {
    case "WAITING":
      return {
        text: `Waiting on your answer${a.answerBy ? ` · by ${a.answerBy}` : ""}`,
        tone: "warning",
        answer: true,
      };
    case "LATE":
      return { text: "The answer window has passed", tone: "warning", answer: true };
    case "YES":
      return { text: "You said yes · waiting on the guest to pay", tone: "info", answer: false };
    case "NO":
      return { text: "You said you can't do it", tone: "muted", answer: false };
    case "NOT_ASKED":
      return { text: "Not booked yet", tone: "muted", answer: false };
  }
}

/**
 * Who recorded the answer, for a link opened again (9.11): "Ana at KOS
 * recorded your yes at 3:10 PM EST." or "You said no at 9:02 AM EST." Null while
 * there's no answer.
 */
export function answeredLine(v: OwnerCharterView): string | null {
  const a = v.answer;
  if ((a.state !== "YES" && a.state !== "NO") || !a.answeredAt) return null;
  const at = withZone(a.answeredAt, v.timezone, "h:mm a");
  const word = a.state === "YES" ? "yes" : "no";
  if ((a.via === "PHONE" || a.via === "TEXT") && a.answeredBy) {
    return `${a.answeredBy} at KOS recorded your ${word} at ${at}.`;
  }
  if (a.via === "PHONE" || a.via === "TEXT") return `KOS recorded your ${word} at ${at}.`;
  if (a.via === "AUTO") return null;
  return `You said ${word} at ${at}.`;
}

/** "A yes still goes through while Nov 28 is free." under a late request. */
export function lateLine(v: Pick<OwnerCharterView, "startsAt" | "timezone">): string {
  return `A yes still goes through while ${formatInTimeZone(v.startsAt, v.timezone, "MMM d")} is free.`;
}

export interface HappenedLine {
  key: string;
  text: string;
  at: Date | null;
}

/**
 * What happened, owner-safe only (9.11), in the order it did: the ask, the
 * answer, a change of time, the booking, the end, and the payout. No guest names, no prices, no staff notes. A
 * booked charter whose time has passed (given `now`) says it sailed, even
 * before the team marks it completed, so the story doesn't stop at Booked.
 * Not one the owner said they can't do: their boat didn't sail it.
 */
export function whatHappened(
  v: OwnerCharterView,
  o: { lastPayout?: LastPayout | null; now?: Date } = {}
): HappenedLine[] {
  const lines: HappenedLine[] = [];
  const a = v.answer;
  // First, so a change that asked the owner again reads before the ask.
  for (const [i, move] of v.moves.entries()) {
    lines.push({
      key: `moved-${i}`,
      text: `Time changed to ${charterWhen({ ...move, timezone: v.timezone })}`,
      at: move.at,
    });
  }
  if (a.askedAt && a.via !== "AUTO")
    lines.push({ key: "asked", text: "KOS asked you", at: a.askedAt });
  if (a.state === "YES" && a.answeredAt) {
    lines.push({
      key: "yes",
      text:
        a.via === "AUTO"
          ? "OK recorded automatically"
          : a.via === "PHONE" || a.via === "TEXT"
            ? "KOS recorded your yes"
            : "You said yes",
      at: a.answeredAt,
    });
  }
  if (a.state === "NO" && a.answeredAt) {
    lines.push({
      key: "no",
      text:
        a.via === "PHONE" || a.via === "TEXT" ? "KOS recorded your no" : "You said you can't do it",
      at: a.answeredAt,
    });
  }
  if (v.stage === "RESERVED" || v.stage === "CONFIRMED" || v.stage === "COMPLETED") {
    lines.push({ key: "booked", text: "Booked", at: v.bookedAt });
  }
  if (v.stage === "CONFIRMED" || v.stage === "COMPLETED") {
    lines.push({
      key: "captain",
      text: v.captainFirstName ? `Capt. ${v.captainFirstName} assigned` : "Captain assigned",
      at: null,
    });
  }
  if (v.stage === "COMPLETED") lines.push({ key: "done", text: "Completed", at: v.endsAt });
  else if (
    (v.stage === "RESERVED" || v.stage === "CONFIRMED") &&
    a.state !== "NO" &&
    o.now &&
    v.endsAt.getTime() <= o.now.getTime()
  ) {
    lines.push({ key: "sailed", text: "Sailed", at: v.endsAt });
  }
  if (v.stage === "CANCELLED") lines.push({ key: "cancelled", text: "Cancelled", at: null });
  if (o.lastPayout?.status === "PAID")
    lines.push({ key: "paid", text: "Paid", at: o.lastPayout.at });
  return inOrder(lines);
}

/** By time. A line with no time of its own comes after every line written before it. */
function inOrder(lines: HappenedLine[]): HappenedLine[] {
  let last = 0;
  return lines
    .map((line) => ({ line, at: (last = line.at?.getTime() ?? last) }))
    .sort((a, b) => a.at - b.at)
    .map(({ line }) => line);
}

/** "Problem with this charter? Tell KOS": the longest note the owner can send. */
export const REPORT_PROBLEM_MAX = 2000;
