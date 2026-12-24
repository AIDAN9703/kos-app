import type { LocalDate } from "@/shared/domain/local-time";
import { SOCIAL_CHANNELS, type PostFormat, type SocialChannel } from "@/shared/domain/values";
import type { SocialPost } from "../marketing.types";

/** The social posts the team plans. Pure. */

export const CHANNEL_LABEL: Record<SocialChannel, string> = {
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  TIKTOK: "TikTok",
  YOUTUBE: "YouTube",
};

export const FORMAT_LABEL: Record<PostFormat, string> = {
  PHOTO: "Photo",
  CAROUSEL: "Carousel",
  REEL: "Reel",
};

/** "Instagram, Facebook", always in the same order. */
export function channelWords(channels: readonly SocialChannel[]): string {
  return SOCIAL_CHANNELS.filter((c) => channels.includes(c))
    .map((c) => CHANNEL_LABEL[c])
    .join(", ");
}

/**
 * SCHEDULED, NEEDS_APPROVAL and UNKNOWN: Buffer has it or may, so nobody publishes it by hand too.
 * OVERDUE: its day has passed and nobody marked it published.
 */
export type PostStatus =
  | "PLANNED"
  | "SCHEDULED"
  | "NEEDS_APPROVAL"
  | "UNKNOWN"
  | "OVERDUE"
  | "PUBLISHED";

export const POST_STATUS_LABEL: Record<PostStatus, string> = {
  PLANNED: "Planned",
  SCHEDULED: "Scheduled",
  NEEDS_APPROVAL: "Needs approval",
  UNKNOWN: "Check Buffer",
  OVERDUE: "Overdue",
  PUBLISHED: "Published",
};

export function postStatus(
  { day, publishedAt, buffer }: Pick<SocialPost, "day" | "publishedAt" | "buffer">,
  today: LocalDate
): PostStatus {
  if (publishedAt !== null) return "PUBLISHED";
  if (buffer?.hold) {
    // The channel that needs someone the most.
    const worst = (["UNKNOWN", "NEEDS_APPROVAL"] as const).find((status) =>
      buffer.shares.some((s) => s.status === status)
    );
    return worst ?? "SCHEDULED";
  }
  return day < today ? "OVERDUE" : "PLANNED";
}

/** By day, then time; one with no time comes first on its day, as a draft does. */
export function byDayThenTime(
  a: Pick<SocialPost, "day" | "minutes">,
  b: Pick<SocialPost, "day" | "minutes">
): number {
  return a.day.localeCompare(b.day) || (a.minutes ?? -1) - (b.minutes ?? -1);
}
