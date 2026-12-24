import type { LocalDate } from "@/shared/domain/local-time";
import { actorFields } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import type { SocialPostFields } from "../marketing.validation";
import { getCampaign } from "../queries/campaigns.reads";
import * as writes from "../queries/social-posts.writes";
import { requireMarketing } from "./campaign-drafts";
import { assertNotInBuffer } from "./social-shares";

/**
 * The social posts the team plans (marketing:send). Marking one published is a note that someone
 * did. One that Buffer has, or may have, can't be changed, moved, deleted or marked published here:
 * that would change nothing there, and Buffer publishes it anyway. Nobody outside the team sees any
 * of it, so it isn't logged.
 */

const CAMPAIGN_GONE = "This campaign no longer exists. Select another.";

async function assertCampaign(ctx: Ctx, campaignId: string | null): Promise<void> {
  if (campaignId === null || (await getCampaign(ctx.tx, campaignId, ctx.now))) return;
  throw new InvalidFields({ campaignId: [CAMPAIGN_GONE] }, CAMPAIGN_GONE);
}

/** For a post someone else deleted meanwhile. */
function assertFound(found: boolean): void {
  if (!found) throw new AccessDenied("Post not found.", 404);
}

/** Any day may be picked, one that has passed too: a post that already went out can be noted. */
export const createSocialPost: UseCase<{ fields: SocialPostFields }, { postId: string }> = async (
  ctx,
  { fields }
) => {
  requireMarketing(ctx);
  await assertCampaign(ctx, fields.campaignId);
  const postId = await writes.insertSocialPost(ctx.tx, {
    ...fields,
    createdByUserId: actorFields(ctx.actor).actorUserId,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return { postId };
};

export const saveSocialPost: UseCase<{ postId: string; fields: SocialPostFields }, void> = async (
  ctx,
  { postId, fields }
) => {
  requireMarketing(ctx);
  await assertNotInBuffer(ctx, postId);
  await assertCampaign(ctx, fields.campaignId);
  assertFound(await writes.updateSocialPost(ctx.tx, postId, { ...fields, updatedAt: ctx.now }));
};

/** To another day, from the calendar. Its time stays. */
export const moveSocialPost: UseCase<{ postId: string; day: LocalDate }, void> = async (
  ctx,
  { postId, day }
) => {
  requireMarketing(ctx);
  await assertNotInBuffer(ctx, postId);
  assertFound(await writes.updateSocialPost(ctx.tx, postId, { day, updatedAt: ctx.now }));
};

/** Someone published it, or marked the wrong one. */
export const markSocialPost: UseCase<{ postId: string; published: boolean }, void> = async (
  ctx,
  { postId, published }
) => {
  requireMarketing(ctx);
  if (published) await assertNotInBuffer(ctx, postId);
  const publishedAt = published ? ctx.now : null;
  assertFound(await writes.updateSocialPost(ctx.tx, postId, { publishedAt, updatedAt: ctx.now }));
};

export const deleteSocialPost: UseCase<{ postId: string }, void> = async (ctx, { postId }) => {
  requireMarketing(ctx);
  await assertNotInBuffer(ctx, postId);
  assertFound(await writes.removeSocialPost(ctx.tx, postId));
};
