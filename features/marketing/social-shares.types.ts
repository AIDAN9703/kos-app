/** Publishing a planned post through Buffer (social-shares.data.ts). Client-safe. */

import type { PostFormat, SocialChannel, SocialShareStatus } from "@/shared/domain/values";
import type { SocialPost } from "./marketing.types";

/** A post on one of its channels, as its sheet shows it. */
export interface SocialShare {
  id: string;
  postId: string;
  channel: SocialChannel;
  status: SocialShareStatus;
  /** When Buffer publishes it, or did. */
  dueAt: Date;
  /** Why it wasn't published. */
  error: string | null;
}

/** The row behind it (marketing.social_post_share), with its post's caption. */
export interface ShareRow extends SocialShare {
  bufferChannelId: string;
  bufferPostId: string | null;
  /** As it was sent: a post can't be edited while Buffer may have it. */
  caption: string;
  createdAt: Date;
  /** While it's SENDING or UNKNOWN: when it was sent. Else its last change. */
  updatedAt: Date;
}

/** One of KOS's accounts, as Buffer has it. */
export interface BufferAccount {
  id: string;
  channel: SocialChannel;
  name: string;
  /** Null when posts can go to it. */
  problem: "DISCONNECTED" | "LOCKED" | null;
  /** Its queue is paused: Buffer publishes nothing until someone resumes it there. */
  paused: boolean;
}

/** The account someone picked for a channel. */
export interface ChosenAccount {
  channel: SocialChannel;
  bufferChannelId: string;
}

/** What goes out, as the confirmation showed it. */
export type ReviewedPost = Pick<SocialPost, "day" | "minutes" | "caption" | "imageUrl">;

/** What decides whether a post can go to Buffer. */
export type SharedPost = ReviewedPost &
  Pick<SocialPost, "channels" | "publishedAt"> & { format: PostFormat | null };

export interface SchedulePostInput {
  postId: string;
  reviewed: ReviewedPost;
  accounts: ChosenAccount[];
}
