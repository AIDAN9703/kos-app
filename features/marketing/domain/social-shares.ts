import {
  atLocalMinutes,
  localDate,
  minutesAfterLocalMidnight,
  TEAM_TIMEZONE,
} from "@/shared/domain/local-time";
import {
  SOCIAL_CHANNELS,
  type SocialChannel,
  type SocialShareStatus,
} from "@/shared/domain/values";
import type { BufferPost } from "@/shared/lib/services/buffer.client";
import type {
  BufferAccount,
  ReviewedPost,
  SharedPost,
  ShareRow,
  SocialShare,
} from "../social-shares.types";
import { canCrop } from "./photo-sizes";
import { CHANNEL_LABEL, channelWords } from "./social-posts";
import { placeholderProblems } from "./placeholder";

/**
 * A planned post in Buffer: what may go, where to, and what Buffer's answers mean. The two things
 * that can't be undone are a post published twice and one on the wrong account, so whatever isn't
 * certain counts as "it may be in Buffer". Pure.
 */

const MINUTE_MS = 60_000;

/** Longer than sending takes: after this nobody is still sending it. */
export const SENDING_MS = 10 * MINUTE_MS;

/** The status now: one still SENDING after that never got its answer recorded. */
export function statusNow(
  share: Pick<ShareRow, "status" | "updatedAt">,
  now: Date
): SocialShareStatus {
  const lost =
    share.status === "SENDING" && now.getTime() - share.updatedAt.getTime() >= SENDING_MS;
  return lost ? "UNKNOWN" : share.status;
}

/** A row as its post's sheet shows it. */
export function shownShare(row: ShareRow, now: Date): SocialShare {
  const { id, postId, channel, dueAt, error } = row;
  return { id, postId, channel, status: statusNow(row, now), dueAt, error };
}

/** Buffer has it, or may. */
export const OPEN_STATUSES = ["SENDING", "SCHEDULED", "NEEDS_APPROVAL", "UNKNOWN"] as const;
export const isOpen = (status: SocialShareStatus): boolean =>
  (OPEN_STATUSES as readonly SocialShareStatus[]).includes(status);

const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * Why the post can't be changed, moved, deleted or marked as published, or null. A day after its
 * time that would change nothing in Buffer, so then it's free, whatever Buffer said last.
 */
export function holdProblem(
  shares: readonly Pick<ShareRow, "status" | "updatedAt" | "dueAt">[],
  now: Date
): string | null {
  const held = shares
    .filter((s) => now.getTime() < s.dueAt.getTime() + DAY_MS)
    .map((s) => statusNow(s, now));
  if (held.includes("UNKNOWN")) return "This post may be in Buffer. Check its status first.";
  return held.some(isOpen) ? "This post is scheduled in Buffer. Change it in Buffer first." : null;
}

/* ── Sending ────────────────────────────────────────────────────────── */

/** Buffer's names for the networks. */
export const BUFFER_SERVICE: Record<SocialChannel, string> = {
  INSTAGRAM: "instagram",
  FACEBOOK: "facebook",
  TIKTOK: "tiktok",
  YOUTUBE: "youtube",
};

/** Posts here hold one image, and YouTube takes only video. */
export const YOUTUBE_LEFT_OUT = "YouTube needs a video. Publish it in YouTube.";

/** The channels still to send: neither in Buffer nor published. */
export function channelsToSend(
  channels: readonly SocialChannel[],
  shares: readonly Pick<SocialShare, "channel" | "status">[]
): SocialChannel[] {
  const done = shares.filter((s) => s.status !== "FAILED").map((s) => s.channel);
  return SOCIAL_CHANNELS.filter(
    (c) => c !== "YOUTUBE" && channels.includes(c) && !done.includes(c)
  );
}

/**
 * Buffer's limits for a photo post, in UTF-16 units; on Instagram a line break counts as two.
 * Facebook's is the longest caption a post can have (CAPTION_MAX).
 */
const CAPTION_LIMIT: Partial<Record<SocialChannel, number>> = { INSTAGRAM: 2_200, TIKTOK: 4_000 };
const captionLength = (caption: string, channel: SocialChannel): number =>
  caption.length + (channel === "INSTAGRAM" ? (caption.match(/\n/g)?.length ?? 0) : 0);

const MIN_AHEAD_MINUTES = 15;

/** The moment a post is planned for; null with no time set. */
export function postDueAt({ day, minutes }: Pick<ReviewedPost, "day" | "minutes">): Date | null {
  return minutes === null ? null : atLocalMinutes(day, minutes, TEAM_TIMEZONE);
}

/** The first thing that keeps a post from going to these channels, or null. */
export function postProblem(
  post: SharedPost,
  toSend: readonly SocialChannel[],
  now: Date
): string | null {
  if (post.publishedAt !== null) return "This post is already published.";
  if (toSend.length === 0) {
    return post.channels.every((c) => c === "YOUTUBE")
      ? YOUTUBE_LEFT_OUT
      : "This post is already in Buffer.";
  }
  if (post.format !== null && post.format !== "PHOTO") {
    return "Only photo posts can be scheduled in Buffer.";
  }
  if (post.imageUrl === null) return "Add an image.";
  const [gap] = placeholderProblems(post.caption);
  if (gap) return gap;
  for (const channel of toSend) {
    const limit = CAPTION_LIMIT[channel];
    if (limit !== undefined && captionLength(post.caption, channel) > limit) {
      return `Shorten the caption to ${limit.toLocaleString("en-US")} characters for ${CHANNEL_LABEL[channel]}.`;
    }
  }
  const dueAt = postDueAt(post);
  if (dueAt === null) return "Select a time.";
  return dueAt.getTime() < now.getTime() + MIN_AHEAD_MINUTES * MINUTE_MS
    ? `Select a time at least ${MIN_AHEAD_MINUTES} minutes from now.`
    : null;
}

/** Whether a post is still the one the confirmation showed. */
export function isAsShown(post: ReviewedPost, reviewed: ReviewedPost): boolean {
  return (
    post.day === reviewed.day &&
    post.minutes === reviewed.minutes &&
    post.caption === reviewed.caption &&
    post.imageUrl === reviewed.imageUrl
  );
}

/** Why a channel's post can't go to the account picked for it (null: none was), or null. */
export function accountProblem(
  channel: SocialChannel,
  accountId: string | null,
  accounts: readonly BufferAccount[]
): string | null {
  const name = CHANNEL_LABEL[channel];
  const of = accounts.filter((a) => a.channel === channel);
  if (of.length === 0) return `Connect ${name} in Buffer, or remove it from this post.`;
  if (accountId === null) return `Select the ${name} account.`;
  const account = of.find((a) => a.id === accountId);
  if (!account) return `The ${name} account changed in Buffer. Review the post again.`;
  if (account.problem === "DISCONNECTED") return `Reconnect ${name} in Buffer.`;
  return account.problem === "LOCKED" ? `Unlock ${name} in Buffer.` : null;
}

/**
 * The image Buffer fetches, and a name that says what kind it is. Ours goes as a JPEG no wider or
 * taller than 2160 pixels, which every network takes; another host's goes as it is.
 */
export function imageForBuffer(imageUrl: string): { url: string; filename: string } {
  const url = new URL(imageUrl);
  if (canCrop(imageUrl)) {
    const drawn = url.searchParams.get("tr");
    const jpeg = "w-2160,h-2160,c-at_max,f-jpg,q-90";
    url.searchParams.set("tr", drawn ? `${drawn}:${jpeg}` : jpeg);
    return { url: url.href, filename: "post.jpg" };
  }
  const kind = /\.(jpe?g|png|webp|heic|avif)$/i.exec(url.pathname)?.[1] ?? "jpg";
  return { url: url.href, filename: `post.${kind.toLowerCase()}` };
}

/* ── Buffer's answers ───────────────────────────────────────────────── */

/** What a share becomes. */
export type ShareOutcome = Pick<ShareRow, "status" | "bufferPostId" | "dueAt" | "error"> & {
  /** When it was published, where Buffer says. */
  sentAt: Date | null;
};

/** By Buffer's status. A draft waits for a person there too. */
const STATUS_OF: Record<string, SocialShareStatus> = {
  draft: "NEEDS_APPROVAL",
  needs_approval: "NEEDS_APPROVAL",
  scheduled: "SCHEDULED",
  sending: "SCHEDULED",
  sent: "PUBLISHED",
  error: "FAILED",
};

/** A post Buffer has, as its share: in step with a new time or an approval given there. */
export function outcomeOf(post: BufferPost, share: Pick<ShareRow, "dueAt">): ShareOutcome {
  const status = STATUS_OF[post.status] ?? "SCHEDULED";
  return {
    status,
    bufferPostId: post.id,
    dueAt: post.dueAt ?? share.dueAt,
    error: status === "FAILED" ? (post.error ?? "Buffer couldn't publish it.") : null,
    sentAt: post.sentAt,
  };
}

/** One that isn't in Buffer, so it can be scheduled again. */
export function failedOutcome(share: Pick<ShareRow, "dueAt">, error: string): ShareOutcome {
  return { status: "FAILED", bufferPostId: null, dueAt: share.dueAt, error, sentAt: null };
}

/** Buffer never said. */
export function unknownOutcome(share: Pick<ShareRow, "dueAt">): ShareOutcome {
  return { status: "UNKNOWN", bufferPostId: null, dueAt: share.dueAt, error: null, sentAt: null };
}

/** Said once Buffer's own list doesn't have it. */
export const NOT_IN_BUFFER = "Buffer didn't receive this post.";

/** Deleted in Buffer. After its time it may have been published first: deleting it there leaves it up. */
export function goneWords(share: Pick<ShareRow, "dueAt">, now: Date): string {
  return now < share.dueAt
    ? "Deleted in Buffer."
    : "No longer in Buffer. Check the account before you schedule it again.";
}

/** The posts Buffer made for a share have to be from these minutes, its clock being a little off. */
export function madeBetween(share: Pick<ShareRow, "updatedAt">): { from: Date; to: Date } {
  const sentAt = share.updatedAt.getTime();
  return { from: new Date(sentAt - 5 * MINUTE_MS), to: new Date(sentAt + SENDING_MS) };
}

/** Links aside, which Buffer may shorten. */
const bare = (text: string): string =>
  text
    .normalize("NFC")
    .replace(/\S*[\w-]\.[a-z]{2,}\/\S*/gi, "")
    .replace(/\s+/g, " ")
    .trim();

const sameMinute = (a: Date | null, b: Date): boolean =>
  a !== null && Math.floor(a.getTime() / MINUTE_MS) === Math.floor(b.getTime() / MINUTE_MS);

/**
 * The post Buffer made for a share whose answer was lost, among those made in its minutes. Its
 * words or its time is enough: taking another's for it is put right by hand, a second one isn't.
 */
export function findLost(
  posts: readonly BufferPost[],
  share: Pick<ShareRow, "bufferChannelId" | "caption" | "dueAt">,
  /** Posts that are another share's already. */
  taken: ReadonlySet<string>
): BufferPost | null {
  const words = bare(share.caption);
  const mine = posts.filter((p) => p.channelId === share.bufferChannelId && !taken.has(p.id));
  const said = mine.filter((p) => words !== "" && bare(p.text) === words);
  return (
    said.find((p) => sameMinute(p.dueAt, share.dueAt)) ??
    said[0] ??
    mine.find((p) => sameMinute(p.dueAt, share.dueAt)) ??
    null
  );
}

/**
 * The day and time of a post once Buffer has one of its shares (`moved`) at another time: its
 * earliest share's. One due before the time the post has now is an earlier try's, and doesn't count.
 */
export function plannedWith(
  post: Pick<ReviewedPost, "day" | "minutes">,
  moved: Pick<ShareRow, "id" | "dueAt">,
  shares: readonly Pick<ShareRow, "id" | "status" | "dueAt">[]
): Pick<ReviewedPost, "day" | "minutes"> {
  const planned = postDueAt(post);
  const others = shares.filter(
    (s) => s.id !== moved.id && s.status !== "FAILED" && planned !== null && s.dueAt >= planned
  );
  const at = new Date(Math.min(...[moved, ...others].map((s) => s.dueAt.getTime())));
  return {
    day: localDate(at, TEAM_TIMEZONE),
    minutes: minutesAfterLocalMidnight(at, TEAM_TIMEZONE),
  };
}

/** Whether every channel of a post is published, the ones that can't go through Buffer included. */
export function isPublishedEverywhere(
  channels: readonly SocialChannel[],
  shares: readonly Pick<ShareRow, "channel" | "status">[]
): boolean {
  return channels.every((c) => shares.some((s) => s.channel === c && s.status === "PUBLISHED"));
}

/* ── Settings > Automations ─────────────────────────────────────────── */

/** "Connected: Instagram, Facebook"; null when Buffer didn't answer. */
export function connectionWords(channels: readonly SocialChannel[] | null): string {
  if (channels === null) return "Not responding";
  return channels.length > 0 ? `Connected: ${channelWords(channels)}` : "Not connected";
}
