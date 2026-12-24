import { scheduleProblem } from "@/features/marketing/domain/campaign-rules";
import {
  atLocalMinutes,
  TEAM_TIMEZONE,
  teamToday,
  type LocalDate,
} from "@/shared/domain/local-time";
import type { BlockerName, CampaignFieldId } from "./send-blockers";

/**
 * A draft's schedule. The day is saved as the draft's planned day, a note on the calendar;
 * the time isn't kept anywhere until it's scheduled, so a draft opened again asks for it instead
 * of guessing one. Days and times are the team's (Miami). Pure.
 */
export interface CampaignWhen {
  /** False: sent as soon as it's been reviewed. */
  later: boolean;
  day: LocalDate | null;
  /** Minutes after midnight: 600 is 10:00 AM. */
  minutes: number | null;
}

/** A time of day and its words: 750 is "12:30 PM". */
function sendTime(minutes: number): { minutes: number; label: string } {
  const hour = Math.floor(minutes / 60);
  return {
    minutes,
    label: `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`,
  };
}

/** The times offered: every half hour while people are up, 6:00 AM to 10:00 PM. */
export const SEND_TIMES = Array.from({ length: 33 }, (_, i) => sendTime(6 * 60 + i * 30));

/** The times offered, with the one already set among them: Buffer can move a post to 10:07 AM. */
export function timesWith(minutes: number | null): typeof SEND_TIMES {
  if (minutes === null || SEND_TIMES.some((t) => t.minutes === minutes)) return SEND_TIMES;
  return [...SEND_TIMES, sendTime(minutes)].sort((a, b) => a.minutes - b.minutes);
}

/** The moment picked; null while something is missing, and for one that goes right away. */
export function goesAt(when: CampaignWhen): Date | null {
  if (!when.later || when.day === null || when.minutes === null) return null;
  return atLocalMinutes(when.day, when.minutes, TEAM_TIMEZONE);
}

/** The planned day's first time offered, standing in until a time is picked. */
const firstTime = (day: LocalDate) => atLocalMinutes(day, SEND_TIMES[0].minutes, TEAM_TIMEZONE);

/** When it would go, to check its offer against: now, or the day picked for it. */
export function likelyAt(when: CampaignWhen, now: Date): Date {
  if (!when.later || when.day === null) return now;
  const at = goesAt(when) ?? firstTime(when.day);
  return at < now ? now : at;
}

/** What a date or time still needs, and the control it's in. */
type WhenProblem = { field: CampaignFieldId; message: string } & BlockerName;

const NO_DAY: WhenProblem = {
  field: "send-day",
  message: "Select a date.",
  what: "send date",
  missing: true,
};
const DAY_PASSED: WhenProblem = {
  field: "send-day",
  message: "This date has passed. Select another date.",
  what: "Send date has passed",
  missing: false,
};
const NO_TIME: WhenProblem = {
  field: "send-time",
  message: "Select a time.",
  what: "send time",
  missing: true,
};

/**
 * What the date and time still need, the date's first; none when they're fine. An empty time is
 * said along with a date to pick again, so nobody fixes one to be told of the other.
 */
export function whenProblems(when: CampaignWhen, now: Date): WhenProblem[] {
  if (!when.later) return [];
  const noTime = when.minutes === null ? [NO_TIME] : [];
  if (when.day === null) return [NO_DAY, ...noTime];
  if (when.day < teamToday(now)) return [DAY_PASSED, ...noTime];
  const at = goesAt(when);
  if (when.day > teamToday(now)) {
    // Said instead of asking for its time: with none yet, even the day's first one is too far.
    const tooFar = scheduleProblem(at ?? firstTime(when.day), now);
    if (tooFar) {
      return [
        {
          field: "send-day",
          message: `${tooFar} This date is saved on the calendar only.`,
          what: "Send date too far ahead",
          missing: false,
        },
      ];
    }
  }
  if (at === null) return noTime;
  const tooSoon = scheduleProblem(at, now);
  return tooSoon
    ? [{ field: "send-time", message: tooSoon, what: "Send time too soon", missing: false }]
    : [];
}
