import { logEvent } from "@/features/history/log";
import { EVENT_TYPES, type EventType } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { NOT_A_DRAFT, campaignLabel, copyName, deleteSummary } from "../domain/campaign-words";
import type { CampaignFields } from "../marketing.types";
import { getCampaign } from "../queries/campaigns.reads";
import * as campaignWrites from "../queries/campaigns.writes";

/** Campaign drafts (marketing:send). A draft saves itself while the team writes it. */

export function requireMarketing(ctx: Ctx): void {
  requireActorCan(ctx.actor, { marketing: ["send"] });
}

/** The campaign, or AccessDenied (404). */
export async function campaignOr404(ctx: Ctx, campaignId: string) {
  const campaign = await getCampaign(ctx.tx, campaignId);
  if (!campaign) throw new AccessDenied("Campaign not found.", 404);
  return campaign;
}

/**
 * A campaign's history line, on the staff member who acted (campaigns have
 * no event column), with the campaign's id and name in data. Only staff act
 * on campaigns by hand; the hourly job's changes aren't anyone's, so they
 * aren't logged.
 */
export async function logCampaignEvent(
  ctx: Ctx,
  e: {
    type: EventType;
    summary: string;
    campaign: { id: string; name: string };
    data?: Record<string, unknown>;
  }
): Promise<void> {
  if (ctx.actor.kind !== "STAFF") return;
  await logEvent(ctx, {
    subjectUserId: ctx.actor.userId,
    type: e.type,
    summary: e.summary,
    data: { campaignId: e.campaign.id, name: e.campaign.name, ...e.data },
  });
}

/** A new, empty draft. An empty name is saved as it is: the screens show "Untitled campaign". */
export const createCampaign: UseCase<{ name: string }, { campaignId: string }> = async (
  ctx,
  input
) => {
  requireMarketing(ctx);
  const campaignId = await campaignWrites.insertCampaign(ctx.tx, {
    name: input.name.trim(),
    createdBy: actorFields(ctx.actor).actorUserId,
    now: ctx.now,
  });
  return { campaignId };
};

/**
 * A copy of any campaign (a draft, a schedule, one already sent) as a new
 * draft by whoever copied it: the same subject, words, button, list and
 * image, named "<name> (copy)", with no schedule and no broadcast.
 */
export const duplicateCampaign: UseCase<{ campaignId: string }, { campaignId: string }> = async (
  ctx,
  input
) => {
  requireMarketing(ctx);
  const from = await campaignOr404(ctx, input.campaignId);
  const campaignId = await campaignWrites.insertCampaign(ctx.tx, {
    name: copyName(from.name),
    createdBy: actorFields(ctx.actor).actorUserId,
    now: ctx.now,
    content: {
      subject: from.subject,
      previewText: from.previewText,
      heading: from.heading,
      body: from.body,
      imageUrl: from.imageUrl,
      buttonLabel: from.buttonLabel,
      buttonUrl: from.buttonUrl,
      audience: from.audience,
    },
  });
  return { campaignId };
};

export const saveCampaignDraft: UseCase<
  { campaignId: string; fields: CampaignFields },
  void
> = async (ctx, input) => {
  requireMarketing(ctx);
  await campaignOr404(ctx, input.campaignId);
  if (!(await campaignWrites.updateDraft(ctx.tx, input.campaignId, input.fields, ctx.now))) {
    throw new ConflictError(NOT_A_DRAFT);
  }
};

/** Deletes a draft (never one sent or scheduled), logged on whoever deleted it. */
export const deleteCampaignDraft: UseCase<{ campaignId: string }, void> = async (ctx, input) => {
  requireMarketing(ctx);
  const campaign = await campaignOr404(ctx, input.campaignId);
  if (!(await campaignWrites.deleteDraft(ctx.tx, input.campaignId))) {
    throw new ConflictError("Only drafts can be deleted.");
  }
  await logCampaignEvent(ctx, {
    type: EVENT_TYPES.CAMPAIGN_DELETED,
    summary: deleteSummary(campaignLabel(campaign)),
    campaign,
  });
};
