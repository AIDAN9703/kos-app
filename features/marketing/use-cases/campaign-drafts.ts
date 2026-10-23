import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import type { CampaignFields } from "../marketing.types";
import { getCampaign } from "../queries/campaigns.reads";
import * as campaignWrites from "../queries/campaigns.writes";

/** Campaign drafts (marketing:send). A draft saves itself while the team writes it. */

export function requireMarketing(ctx: Ctx): void {
  requireActorCan(ctx.actor, { marketing: ["send"] });
}

const NOT_A_DRAFT = "This campaign has already been sent or scheduled.";

/** The campaign, or AccessDenied (404). */
export async function campaignOr404(ctx: Ctx, campaignId: string) {
  const campaign = await getCampaign(ctx.tx, campaignId);
  if (!campaign) throw new AccessDenied("Campaign not found.", 404);
  return campaign;
}

export const createCampaign: UseCase<{ name: string }, { campaignId: string }> = async (
  ctx,
  input
) => {
  requireMarketing(ctx);
  const campaignId = await campaignWrites.insertCampaign(ctx.tx, {
    name: input.name.trim() || "Untitled campaign",
    createdBy: actorFields(ctx.actor).actorUserId,
    now: ctx.now,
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

export const deleteCampaignDraft: UseCase<{ campaignId: string }, void> = async (ctx, input) => {
  requireMarketing(ctx);
  await campaignOr404(ctx, input.campaignId);
  if (!(await campaignWrites.deleteDraft(ctx.tx, input.campaignId))) {
    throw new ConflictError("Only drafts can be deleted.");
  }
};
