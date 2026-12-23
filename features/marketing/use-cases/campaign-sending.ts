import { EVENT_TYPES } from "@/shared/domain/event-types";
import { ConflictError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { campaignLabel, sendSummary, unscheduleSummary } from "../domain/campaign-words";
import { getCampaign } from "../queries/campaigns.reads";
import * as campaignWrites from "../queries/campaigns.writes";
import { campaignOr404, logCampaignEvent, requireMarketing } from "./campaign-drafts";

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

/**
 * Resend took the broadcast (its id), or gave no answer (null: it may be
 * going out, so the claim stays). Either way the send or schedule is logged
 * on whoever pressed Send: the campaign page's "Sent by" reads it.
 */
export const recordCampaignBroadcast: UseCase<
  { campaignId: string; resendBroadcastId: string | null },
  void
> = async (ctx, input) => {
  requireMarketing(ctx);
  if (input.resendBroadcastId) {
    await campaignWrites.setBroadcastId(ctx.tx, input.campaignId, input.resendBroadcastId, ctx.now);
  }
  const campaign = await getCampaign(ctx.tx, input.campaignId);
  if (!campaign || campaign.status === "DRAFT") return;
  const scheduledAt = campaign.status === "SCHEDULED" ? campaign.scheduledAt : null;
  await logCampaignEvent(ctx, {
    type: scheduledAt ? EVENT_TYPES.CAMPAIGN_SCHEDULED : EVENT_TYPES.CAMPAIGN_SENT,
    summary: sendSummary({
      label: campaignLabel(campaign),
      recipients: campaign.recipientCount,
      scheduledAt,
      answered: input.resendBroadcastId !== null,
    }),
    campaign,
    data: {
      recipients: campaign.recipientCount,
      scheduledAt,
      resendBroadcastId: input.resendBroadcastId,
      ...(input.resendBroadcastId ? {} : { resendAnswered: false }),
    },
  });
};

/** Resend refused the broadcast: the campaign is a draft again, as it was. */
export const releaseCampaignSend: UseCase<{ campaignId: string }, void> = async (ctx, input) => {
  requireMarketing(ctx);
  await campaignWrites.releaseClaim(ctx.tx, input.campaignId, ctx.now);
};

/** A schedule cancelled in Resend: the campaign is an editable draft again, logged on whoever cancelled it. */
export const unscheduleCampaign: UseCase<
  { campaignId: string; resendBroadcastId: string },
  void
> = async (ctx, input) => {
  requireMarketing(ctx);
  const campaign = await campaignOr404(ctx, input.campaignId);
  if (
    !(await campaignWrites.unschedule(ctx.tx, input.campaignId, input.resendBroadcastId, ctx.now))
  ) {
    throw new ConflictError("Only a scheduled campaign can be cancelled.");
  }
  await logCampaignEvent(ctx, {
    type: EVENT_TYPES.CAMPAIGN_UNSCHEDULED,
    summary: unscheduleSummary(campaignLabel(campaign)),
    campaign,
    data: { scheduledAt: campaign.scheduledAt, resendBroadcastId: input.resendBroadcastId },
  });
};

/**
 * What Resend says became of a scheduled campaign whose time has passed (the
 * hourly job): SENT at Resend's time, or a DRAFT again (cancelled in Resend).
 * Only that schedule changes: one cancelled or re-sent meanwhile is left as
 * it is (`changed` false).
 */
export const recordScheduledOutcome: UseCase<
  {
    campaignId: string;
    resendBroadcastId: string;
    outcome: "SENT" | "DRAFT";
    sentAt: Date | null;
  },
  { changed: boolean }
> = async (ctx, input) => {
  requireMarketing(ctx);
  const changed =
    input.outcome === "SENT"
      ? await campaignWrites.markScheduledSent(
          ctx.tx,
          input.campaignId,
          input.resendBroadcastId,
          input.sentAt ?? ctx.now,
          ctx.now
        )
      : await campaignWrites.unschedule(ctx.tx, input.campaignId, input.resendBroadcastId, ctx.now);
  return { changed };
};
