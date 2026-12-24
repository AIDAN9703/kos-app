import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { socialPosts, socialShares } from "@/database/schema";
import { SOCIAL_CHANNELS } from "@/shared/domain/values";
import { OPEN_STATUSES } from "../domain/social-shares";
import type { ShareRow } from "../social-shares.types";

/** Planned posts on KOS's accounts, through Buffer. Not access-checked: the doors are. */

const s = socialShares;

const fields = {
  id: s.id,
  postId: s.postId,
  channel: s.channel,
  bufferChannelId: s.bufferChannelId,
  status: s.status,
  dueAt: s.dueAt,
  bufferPostId: s.bufferPostId,
  error: s.error,
  caption: socialPosts.caption,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
};

const selectShares = (q: Queryable) =>
  q.select(fields).from(s).innerJoin(socialPosts, eq(socialPosts.id, s.postId));

/** These posts' shares, each post's in the channels' order. */
export async function listShares(q: Queryable, postIds: string[]): Promise<ShareRow[]> {
  if (postIds.length === 0) return [];
  const rows = await selectShares(q).where(inArray(s.postId, postIds));
  return rows.sort(
    (a, b) => SOCIAL_CHANNELS.indexOf(a.channel) - SOCIAL_CHANNELS.indexOf(b.channel)
  );
}

/** The ones Buffer has or may have that were due after this, the next due first. */
export async function openShares(q: Queryable, dueAfter: Date, limit: number): Promise<ShareRow[]> {
  return selectShares(q)
    .where(and(inArray(s.status, OPEN_STATUSES), gt(s.dueAt, dueAfter)))
    .orderBy(asc(s.dueAt))
    .limit(limit);
}

/** Of these posts in Buffer, the ones a share has already. */
export async function takenBufferPosts(q: Queryable, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await q.select({ id: s.bufferPostId }).from(s).where(inArray(s.bufferPostId, ids));
  return new Set(rows.flatMap((r) => (r.id === null ? [] : [r.id])));
}
