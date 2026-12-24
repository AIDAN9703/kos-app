import { logEvent } from "@/features/history/log";
import { lockOffer } from "@/features/offers/queries/offers.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { ConflictError, UserFacingError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { offerSendProblem, offerTextProblem } from "../domain/campaign-offer";
import { textDueAt } from "../domain/campaign-text";
import { CHANGED_SINCE, isAsReviewed, type ReviewedCampaign } from "../domain/campaign-review";
import {
  campaignLabel,
  failedSummary,
  NOT_A_DRAFT,
  sendSummary,
  unscheduleSummary,
} from "../domain/campaign-words";
import type { Campaign, CampaignResults } from "../marketing.types";
import { campaignSenderId, getCampaign } from "../queries/campaigns.reads";
import * as campaignWrites from "../queries/campaigns.writes";
import { campaignOr404, logCampaignEvent, requireMarketing } from "./campaign-drafts";

/**
 * The database side of sending a campaign. sendCampaignFlow claims the draft,
 * asks Resend for the broadcast, then records it (or releases the claim when
 * Resend refused), so two clicks never send twice.
 */

/**
 * Claims the draft and returns it as it will go out: nobody can edit it after this. Its offer's
 * row is locked before the offer is read, as every change to an offer locks it, so either the
 * change came first and is seen here, or it finds this campaign and is refused (changeOffer). A
 * campaign that isn't what the sender `reviewed`, or an offer that won't work when the email goes,
 * undoes the claim. Lock order: campaign, offer.
 */
export const claimCampaignSend: UseCase<
  {
    campaignId: string;
    /** What they saw, and what the send was checked and counted on. */
    reviewed: ReviewedCampaign;
    recipientCount: number;
    /** Who its text reaches; null when it has none. */
    textRecipientCount: number | null;
    scheduledAt: Date | null;
  },
  Campaign
> = async (ctx, input) => {
  requireMarketing(ctx);
  await campaignOr404(ctx, input.campaignId);
  const claimed = await campaignWrites.claimSend(ctx.tx, input.campaignId, {
    recipientCount: input.recipientCount,
    textRecipientCount: input.textRecipientCount,
    scheduledAt: input.scheduledAt,
    now: ctx.now,
  });
  if (!claimed) throw new ConflictError(NOT_A_DRAFT);
  let campaign = await campaignOr404(ctx, input.campaignId);
  if (campaign.offerId !== null) {
    await lockOffer(ctx.tx, campaign.offerId);
    campaign = await campaignOr404(ctx, input.campaignId);
  }
  const goesAt = input.scheduledAt ?? ctx.now;
  const problem =
    campaign.offer &&
    (offerSendProblem(campaign.offer, goesAt) ??
      (input.textRecipientCount ? offerTextProblem(campaign.offer, goesAt) : null));
  if (problem) throw new UserFacingError(problem);
  if (!isAsReviewed(campaign, input.reviewed, ctx.now)) throw new ConflictError(CHANGED_SINCE);
  return campaign;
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
  const claimed = await getCampaign(ctx.tx, input.campaignId);
  if (input.resendBroadcastId) {
    // Its texts follow the email, in their own hours. With no answer from Resend none go.
    const due = claimed?.textRecipientCount ? textDueAt(claimed.scheduledAt ?? ctx.now) : null;
    const { campaignId, resendBroadcastId } = input;
    await campaignWrites.setBroadcastId(ctx.tx, campaignId, resendBroadcastId, due, ctx.now);
  }
  const campaign = claimed && (await getCampaign(ctx.tx, input.campaignId));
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

/**
 * Resend took a campaign and then sent it to nobody (the hourly job): it's a draft again, so it
 * can be sent once the cause is gone. The history says so on whoever sent it, and the draft's page
 * reads it from there (failedSend).
 */
export const recordFailedSend: UseCase<
  { campaignId: string; resendBroadcastId: string; due: Date },
  { changed: boolean }
> = async (ctx, input) => {
  requireMarketing(ctx);
  const campaign = await campaignOr404(ctx, input.campaignId);
  const changed = await campaignWrites.undoFailedSend(
    ctx.tx,
    input.campaignId,
    input.resendBroadcastId,
    ctx.now
  );
  const sender = changed ? await campaignSenderId(ctx.tx, input.campaignId) : null;
  if (sender) {
    await logEvent(ctx, {
      subjectUserId: sender,
      type: EVENT_TYPES.CAMPAIGN_FAILED,
      summary: failedSummary(campaignLabel(campaign)),
      data: {
        campaignId: campaign.id,
        name: campaign.name,
        due: input.due,
        resendBroadcastId: input.resendBroadcastId,
      },
    });
  }
  return { changed };
};

/** Cancel sending, on a campaign whose texts haven't all gone: no more go. The ones sent stay sent. */
export const cancelCampaignTexts: UseCase<{ campaignId: string }, void> = async (ctx, input) => {
  requireMarketing(ctx);
  const campaign = await campaignOr404(ctx, input.campaignId);
  if (!(await campaignWrites.finishTexts(ctx.tx, input.campaignId, ctx.now))) {
    throw new ConflictError("This campaign's SMS has already been sent.");
  }
  await logCampaignEvent(ctx, {
    type: EVENT_TYPES.CAMPAIGN_TEXT_CANCELLED,
    summary: `Cancelled the SMS of “${campaignLabel(campaign)}”`,
    campaign,
  });
};

/** A campaign's texts are done: everyone was tried, or the day's hours ended (campaign-texts.flow.ts). */
export const finishCampaignTexts: UseCase<{ campaignId: string }, void> = async (ctx, input) => {
  requireMarketing(ctx);
  await campaignWrites.finishTexts(ctx.tx, input.campaignId, ctx.now);
};

/** What Resend counted for a campaign that went out (campaign-results.flow.ts). Not an edit: nothing is logged. */
export const recordCampaignResults: UseCase<
  { campaignId: string; resendBroadcastId: string; counts: Omit<CampaignResults, "at"> },
  { changed: boolean }
> = async (ctx, { campaignId, resendBroadcastId, counts }) => {
  requireMarketing(ctx);
  const results = { ...counts, at: ctx.now };
  return {
    changed: await campaignWrites.saveResults(ctx.tx, campaignId, resendBroadcastId, results),
  };
};
