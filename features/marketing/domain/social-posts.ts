import type { LocalDate } from "@/shared/domain/local-time";
import { SOCIAL_CHANNELS, type SocialChannel } from "@/shared/domain/values";
import type { SocialPost } from "../marketing.types";

/** The social posts the team plans. Pure. */

export const CHANNEL_LABEL: Record<SocialChannel, string> = {
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  TIKTOK: "TikTok",
  YOUTUBE: "YouTube",
};

/** "Instagram, Facebook", always in the same order. */
export function channelWords(channels: readonly SocialChannel[]): string {
  return SOCIAL_CHANNELS.filter((c) => channels.includes(c))
    .map((c) => CHANNEL_LABEL[c])
    .join(", ");
}

/** OVERDUE: its day has passed and nobody marked it published. */
export type PostStatus = "PLANNED" | "OVERDUE" | "PUBLISHED";

export function postStatus(
  post: Pick<SocialPost, "day" | "publishedAt">,
  today: LocalDate
): PostStatus {
  if (post.publishedAt !== null) return "PUBLISHED";
  return post.day < today ? "OVERDUE" : "PLANNED";
}

/** By day, then time; one with no time comes first on its day, as a draft does. */
export function byDayThenTime(
  a: Pick<SocialPost, "day" | "minutes">,
  b: Pick<SocialPost, "day" | "minutes">
): number {
  return a.day.localeCompare(b.day) || (a.minutes ?? -1) - (b.minutes ?? -1);
}
