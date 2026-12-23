import { scheduleProblem } from "@/features/marketing/domain/campaign-rules";
import {
  atLocalMinutes,
  TEAM_TIMEZONE,
  teamToday,
  type LocalDate,
} from "@/shared/domain/local-time";
import type { CampaignFieldId } from "./send-blockers";

/**
 * "When it goes" on a draft. The day is saved as the draft's planned day, a note on the calendar;
 * the time isn't kept anywhere until it's scheduled, so a draft opened again asks for it instead
 * of guessing one. Days and times are the team's (Miami). Pure.
 */
export interface CampaignWhen {
  /** False: as soon as it's been reviewed. */
  later: boolean;
  day: LocalDate | null;
  /** Minutes after midnight: 600 is 10:00 AM. */
  minutes: number | null;
}

/** The times offered: every half hour while people are up, 6:00 AM to 10:00 PM. */
export const SEND_TIMES: { minutes: number; label: string }[] = Array.from(
  { length: 33 },
  (_, i) => {
    const minutes = 6 * 60 + i * 30;
    const hour = Math.floor(minutes / 60);
    return {
      minutes,
      label: `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`,
    };
  }
);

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

/** What the day and time still need, the control it's in and what to do there; null when they're fine. */
export function whenProblem(
  when: CampaignWhen,
  now: Date
): { field: CampaignFieldId; message: string; fix: string } | null {
  if (!when.later) return null;
  if (when.day === null) return { field: "send-day", message: "Pick a day.", fix: "pick a day" };
  if (when.day < teamToday(now)) {
    return {
      field: "send-day",
      message: "That day has passed. Pick another.",
      fix: "pick another day",
    };
  }
  const at = goesAt(when);
  if (when.day > teamToday(now)) {
    // Said before its time is asked for: with none yet, even the day's first one is too far.
    const tooFar = scheduleProblem(at ?? firstTime(when.day), now);
    if (tooFar) {
      return {
        field: "send-day",
        message: `${tooFar} Until then, this day is on your calendar.`,
        fix: "pick a sooner day",
      };
    }
  }
  if (at === null) return { field: "send-time", message: "Pick a time.", fix: "pick a time" };
  const tooSoon = scheduleProblem(at, now);
  return tooSoon ? { field: "send-time", message: tooSoon, fix: "pick a later time" } : null;
}
