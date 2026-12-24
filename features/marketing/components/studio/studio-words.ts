import { formatInTimeZone } from "date-fns-tz";
import type { KeyDate } from "@/features/marketing/domain/key-dates";
import { channelWords, FORMAT_LABEL } from "@/features/marketing/domain/social-posts";
import type { IdeaRun, StudioPage } from "@/features/marketing/studio.types";
import type { IdeaKind, KeptPost } from "@/features/marketing/studio.validation";
import {
  addDays,
  atLocalMinutes,
  localDate,
  middayUtc,
  monthOf,
  TEAM_TIMEZONE,
  teamToday,
} from "@/shared/domain/local-time";
import { localDayWords, timeWords } from "@/shared/domain/when-words";
import { teamDay, teamTime } from "../screen-words";

/** What Idea Studio's screens say. Pure: the page passes `now`. */

export const KIND_LABEL: Record<IdeaKind, string> = {
  POST: "Social posts",
  EMAIL: "Email campaign",
};

/** "Reel · Instagram, TikTok · Thu, Jan 7, 2027, 6:00 PM ET" */
export function postFacts(
  post: Pick<KeptPost, "format" | "channels" | "day" | "minutes">,
  now: Date
): string {
  const { day, minutes } = post;
  const when =
    day === null
      ? []
      : minutes === null
        ? [localDayWords(day, now)]
        : [teamTime(atLocalMinutes(day, minutes, TEAM_TIMEZONE), now)];
  return [FORMAT_LABEL[post.format], channelWords(post.channels), ...when].join(" · ");
}

/** What tells one run from another: "Today, 2:15 PM · Sunset cruises". */
export function runWords(run: Pick<IdeaRun, "createdAt" | "topic">, now: Date): string {
  const today = teamToday(now);
  const day = localDate(run.createdAt, TEAM_TIMEZONE);
  const dayWords =
    day === today
      ? "Today"
      : day === addDays(today, -1)
        ? "Yesterday"
        : teamDay(run.createdAt, now);
  return [`${dayWords}, ${timeWords(run.createdAt, TEAM_TIMEZONE)}`, run.topic]
    .filter(Boolean)
    .join(" · ");
}

/** "Mon, Feb 15, 2027", or an event's days: "Feb 10–14", "Apr 30–May 2". */
export function keyDateDays({ from, to }: Pick<KeyDate, "from" | "to">, now: Date): string {
  if (from === to) return localDayWords(from, now);
  const short = (day: string, format: string) => formatInTimeZone(middayUtc(day), "UTC", format);
  return `${short(from, "MMM d")}–${short(to, monthOf(from) === monthOf(to) ? "d" : "MMM d")}`;
}

/** "55 ft · up to 12" */
export function boatFacts(
  boat: Pick<StudioPage["boats"][number], "lengthFt" | "capacity">
): string {
  return [
    ...(boat.lengthFt === null ? [] : [`${boat.lengthFt} ft`]),
    `up to ${boat.capacity}`,
  ].join(" · ");
}

/** An email's body as someone reads it: no asterisks, and a word where the name goes. */
export function bodyWords(body: string): string {
  return body.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\{\{\s*first_name\s*\}\}/gi, "there");
}
