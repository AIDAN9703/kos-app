import { actorFields } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, UserFacingError } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import {
  channelsToSend,
  holdProblem,
  isAsShown,
  isPublishedEverywhere,
  NOT_IN_BUFFER,
  plannedWith,
  postDueAt,
  postProblem,
  type ShareOutcome,
} from "../domain/social-shares";
import { CHANNEL_LABEL } from "../domain/social-posts";
import { updateSocialPost } from "../queries/social-posts.writes";
import { listShares } from "../queries/social-shares.reads";
import * as writes from "../queries/social-shares.writes";
import type { SchedulePostInput, SharedPost, ShareRow } from "../social-shares.types";
import { requireMarketing } from "./campaign-drafts";

/**
 * The database side of publishing a post through Buffer (marketing:send). schedulePostFlow claims
 * its channels, asks Buffer for each, then records each answer, so two presses never publish twice.
 */

async function lockedPost(ctx: Ctx, postId: string): Promise<SharedPost> {
  const post = await writes.lockPost(ctx.tx, postId);
  if (!post) throw new AccessDenied("Post not found.", 404);
  return post;
}

/**
 * Refuses a change to a post that Buffer has or may have. It holds the post, so nobody can send it
 * before the change is saved.
 */
export async function assertNotInBuffer(ctx: Ctx, postId: string): Promise<void> {
  await lockedPost(ctx, postId);
  const problem = holdProblem(await listShares(ctx.tx, [postId]), ctx.now);
  if (problem) throw new ConflictError(problem);
}

/** A share as it was when Buffer was asked about it. */
export type SeenShare = Pick<ShareRow, "id" | "postId" | "status" | "updatedAt">;

export type ClaimedShare = SeenShare & Pick<ShareRow, "channel" | "bufferChannelId" | "dueAt">;

/**
 * Claims each channel for sending before Buffer is asked: a new row, or the one that FAILED, as
 * SENDING. Whoever comes second finds them claimed and is refused. So is a post that isn't the one
 * the confirmation showed, or a channel nobody picked an account for.
 */
export const claimShares: UseCase<
  SchedulePostInput,
  { post: SharedPost; shares: ClaimedShare[] }
> = async (ctx, { postId, reviewed, accounts }) => {
  requireMarketing(ctx);
  const post = await lockedPost(ctx, postId);
  const before = await listShares(ctx.tx, [postId]);
  const toSend = channelsToSend(post.channels, before);
  const problem = postProblem(post, toSend, ctx.now);
  if (problem) throw new UserFacingError(problem);
  const picked = toSend.map((channel) => {
    const account = accounts.find((a) => a.channel === channel);
    if (!account) throw new UserFacingError(`Select the ${CHANNEL_LABEL[channel]} account.`);
    return account;
  });
  if (!isAsShown(post, reviewed) || accounts.length !== picked.length) {
    throw new ConflictError("This post changed. Review it again.");
  }

  const shares: ClaimedShare[] = [];
  for (const account of picked) {
    const row = {
      postId,
      ...account,
      status: "SENDING" as const,
      dueAt: postDueAt(post) ?? ctx.now,
      bufferPostId: null,
      error: null,
      createdByUserId: actorFields(ctx.actor).actorUserId,
      updatedAt: ctx.now,
    };
    const failed = before.find((s) => s.channel === account.channel);
    if (failed) await writes.updateShare(ctx.tx, failed.id, row);
    const id = failed?.id ?? (await writes.insertShare(ctx.tx, { ...row, createdAt: ctx.now }));
    shares.push({ id, ...row });
  }
  return { post, shares };
};

/**
 * What Buffer said of a share. Only the share it was asked about changes: one sent again or
 * recorded meanwhile stays as it is (`changed` false). A new time set in Buffer moves the post too.
 * Once every channel of the post is published, so is the post.
 */
export const recordShare: UseCase<
  {
    share: SeenShare;
    outcome: ShareOutcome;
    /** Buffer made the post for this very share, so no other one can have it. */
    made?: boolean;
  },
  { changed: boolean }
> = async (ctx, { share, outcome, made = false }) => {
  requireMarketing(ctx);
  const post = await writes.lockPost(ctx.tx, share.postId);
  const shares = post ? await listShares(ctx.tx, [share.postId]) : [];
  const current = shares.find((s) => s.id === share.id);
  if (
    !post ||
    current?.status !== share.status ||
    current.updatedAt.getTime() !== share.updatedAt.getTime()
  ) {
    return { changed: false };
  }
  const { sentAt, ...changes } = outcome;
  if (made && changes.bufferPostId !== null) {
    await writes.freeBufferPost(ctx.tx, changes.bufferPostId, share.id, NOT_IN_BUFFER, ctx.now);
  }
  await writes.updateShare(ctx.tx, share.id, {
    ...changes,
    // Until it's known, this is when it was sent: what Buffer made for it is looked for from there.
    updatedAt: changes.status === "UNKNOWN" ? current.updatedAt : ctx.now,
  });
  const after = shares.map((s) => (s.id === share.id ? { ...s, status: changes.status } : s));
  const published = post.publishedAt === null && isPublishedEverywhere(post.channels, after);
  // Only when Buffer has a new time: someone may have picked another day since the last one passed.
  const moved = changes.status !== "FAILED" && changes.dueAt.getTime() !== current.dueAt.getTime();
  if (published || moved) {
    await updateSocialPost(ctx.tx, share.postId, {
      ...(moved ? plannedWith(post, { id: share.id, dueAt: changes.dueAt }, shares) : {}),
      ...(published ? { publishedAt: sentAt ?? ctx.now } : {}),
      updatedAt: ctx.now,
    });
  }
  return { changed: true };
};
