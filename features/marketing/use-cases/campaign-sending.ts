import { ConflictError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import * as campaignWrites from "../queries/campaigns.writes";
import { campaignOr404, requireMarketing } from "./campaign-drafts";

/**
 * The database side of sending a campaign. sendCampaignFlow claims the draft,
 * asks Resend for the broadcast, then records it (or releases the claim when
 * Resend refused), so two clicks never send twice.
 */

export const claimCampaignSend: UseCase<
  { campaignId: string; recipientCount: number; scheduledAt: Date | null },
  void
> = async (ctx, input) => {
  requireMarketing(ctx);
  await campaignOr404(ctx, input.campaignId);
  const claimed = await campaignWrites.claimSend(ctx.tx, input.campaignId, {
    recipientCount: input.recipientCount,
    scheduledAt: input.scheduledAt,
    now: ctx.now,
  });
  if (!claimed) throw new ConflictError("This campaign has already been sent or scheduled.");
};

export const recordCampaignBroadcast: UseCase<
  { campaignId: string; resendBroadcastId: string },
  void
> = async (ctx, input) => {
  requireMarketing(ctx);
  await campaignWrites.setBroadcastId(ctx.tx, input.campaignId, input.resendBroadcastId, ctx.now);
};

/** Resend refused the broadcast: the campaign is a draft again, as it was. */
export const releaseCampaignSend: UseCase<{ campaignId: string }, void> = async (ctx, input) => {
  requireMarketing(ctx);
  await campaignWrites.releaseClaim(ctx.tx, input.campaignId, ctx.now);
};

/** A schedule cancelled in Resend: the campaign is an editable draft again. */
export const unscheduleCampaign: UseCase<
  { campaignId: string; resendBroadcastId: string },
  void
> = async (ctx, input) => {
  requireMarketing(ctx);
  if (
    !(await campaignWrites.unschedule(ctx.tx, input.campaignId, input.resendBroadcastId, ctx.now))
  ) {
    throw new ConflictError("Only a scheduled campaign can be cancelled.");
  }
};
