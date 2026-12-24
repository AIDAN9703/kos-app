import {
  channelWords,
  POST_STATUS_LABEL,
  postStatus,
  type PostStatus,
} from "@/features/marketing/domain/social-posts";
import type {
  CalendarCampaign,
  MarketingCalendar,
  SocialPost,
} from "@/features/marketing/marketing.types";
import {
  minutesAfterLocalMidnight,
  TEAM_TIMEZONE,
  type LocalDate,
} from "@/shared/domain/local-time";
import { timeWords } from "@/shared/domain/when-words";
import { postTime } from "./suite-words";

/** What's on the calendar's days: its campaigns and social posts. Pure. */

export type CalendarItem =
  | { kind: "campaign"; of: CalendarCampaign }
  | { kind: "post"; of: SocialPost };

/** Minutes after midnight; nothing set comes before midnight, so first. */
function minutesOf(item: CalendarItem): number {
  if (item.kind === "post") return item.of.minutes ?? -1;
  return item.of.at ? minutesAfterLocalMidnight(item.of.at, TEAM_TIMEZONE) : -1;
}

/** A day's campaigns, then its posts, each by time: posts never push an email out of sight. */
export function itemsOn(
  calendar: Pick<MarketingCalendar, "campaigns" | "posts">,
  day: LocalDate
): CalendarItem[] {
  const byTime = (items: CalendarItem[]) =>
    items.filter((item) => item.of.day === day).sort((a, b) => minutesOf(a) - minutesOf(b));
  return [
    ...byTime(calendar.campaigns.map((of) => ({ kind: "campaign", of }))),
    ...byTime(calendar.posts.map((of) => ({ kind: "post", of }))),
  ];
}

/** What an item's color says. ATTENTION: a campaign that wasn't sent, or a post that needs someone. */
export type ItemLook = "DRAFT" | "SCHEDULED" | "DONE" | "POST" | "ATTENTION";

const POST_LOOK: Record<PostStatus, ItemLook> = {
  PLANNED: "POST",
  SCHEDULED: "SCHEDULED",
  NEEDS_APPROVAL: "ATTENTION",
  UNKNOWN: "ATTENTION",
  OVERDUE: "ATTENTION",
  PUBLISHED: "DONE",
};

export function itemLook(item: CalendarItem, today: LocalDate): ItemLook {
  if (item.kind === "post") return POST_LOOK[postStatus(item.of, today)];
  if (item.of.notSent) return "ATTENTION";
  return item.of.status === "SENT" ? "DONE" : item.of.status;
}

/** The line under its name: what's wrong with it, else its time. Null for a post with no time. */
export function itemLine(item: CalendarItem, today: LocalDate): string | null {
  if (item.kind === "post") {
    const status = postStatus(item.of, today);
    return POST_LOOK[status] === "ATTENTION" ? POST_STATUS_LABEL[status] : postTime(item.of);
  }
  const { at, notSent } = item.of;
  if (notSent) return "Not sent";
  return at ? timeWords(at, TEAM_TIMEZONE) : "Draft";
}

export const itemName = (item: CalendarItem): string =>
  item.kind === "post" ? item.of.title : item.of.label;

/** All of it in words, for a screen reader: "Sunset reel, planned, 10:00 AM, Instagram, TikTok". */
export function itemLabel(item: CalendarItem, today: LocalDate): string {
  const facts =
    item.kind === "post"
      ? [
          POST_STATUS_LABEL[postStatus(item.of, today)].toLowerCase(),
          postTime(item.of),
          channelWords(item.of.channels),
        ]
      : [
          item.of.notSent ? "not sent" : item.of.status.toLowerCase(),
          item.of.at && timeWords(item.of.at, TEAM_TIMEZONE),
        ];
  return [itemName(item), ...facts].filter(Boolean).join(", ");
}

/** A campaign with a send time, or one that went, stays put, and so does a post that's out or in Buffer. */
export function canMove(item: CalendarItem): boolean {
  if (item.kind === "campaign") return item.of.status === "DRAFT";
  return item.of.publishedAt === null && !item.of.buffer?.hold;
}

/** A draft can only be planned ahead. A post may be put on any day: it's a note of when it went. */
export function canMoveTo(item: CalendarItem, day: LocalDate, today: LocalDate): boolean {
  return canMove(item) && day !== item.of.day && (item.kind === "post" || day >= today);
}

/** The calendar with one item on another day, as it's shown while the move is saved. */
export function moved(
  calendar: MarketingCalendar,
  { item, day }: { item: CalendarItem; day: LocalDate }
): MarketingCalendar {
  const move = <T extends { id: string; day: LocalDate }>(all: T[]): T[] =>
    all.map((one) => (one.id === item.of.id ? { ...one, day } : one));
  return item.kind === "post"
    ? { ...calendar, posts: move(calendar.posts) }
    : { ...calendar, campaigns: move(calendar.campaigns) };
}
