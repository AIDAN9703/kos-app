import { logEvent } from "@/features/history/log";
import { getOfferSummary } from "@/features/offers/queries/offers.reads";
import { EVENT_TYPES, type EventType } from "@/shared/domain/event-types";
import { teamToday, type LocalDate } from "@/shared/domain/local-time";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { canGoInEmail, CANT_GO_IN_EMAIL } from "../domain/campaign-offer";
import { NOT_A_DRAFT, campaignLabel, copyName, deleteSummary } from "../domain/campaign-words";
import { STARTERS, type CampaignStarter } from "../domain/starters";
import type { CampaignFields } from "../marketing.types";
import { hasTexts } from "../queries/campaign-texts.reads";
import { getCampaign } from "../queries/campaigns.reads";
import * as campaignWrites from "../queries/campaigns.writes";

/** Campaign drafts (marketing:send). A draft saves itself while the team writes it. */

export function requireMarketing(ctx: Ctx): void {
  requireActorCan(ctx.actor, { marketing: ["send"] });
}

/** The campaign, or AccessDenied (404). */
export async function campaignOr404(ctx: Ctx, campaignId: string) {
  const campaign = await getCampaign(ctx.tx, campaignId, ctx.now);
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

/**
 * An offer picked for a draft can go in an email today. It isn't locked: the send asks again with
 * the offer's row held (claimCampaignSend), and the foreign key keeps a deleted one out.
 */
async function assertOfferFits(ctx: Ctx, offerId: string | null): Promise<void> {
  if (offerId === null) return;
  const offer = await getOfferSummary(ctx.tx, offerId, ctx.now);
  if (!offer || !canGoInEmail(offer)) {
    throw new InvalidFields({ offerId: [CANT_GO_IN_EMAIL] }, CANT_GO_IN_EMAIL);
  }
}

const DATE_PASSED = "This date has passed. Select another date.";

function assertDayAhead(ctx: Ctx, day: LocalDate | null): void {
  if (day !== null && day < teamToday(ctx.now)) {
    throw new InvalidFields({ day: [DATE_PASSED] }, DATE_PASSED);
  }
}

/**
 * A new draft with a starter's words, the offer and the planned day it was started with. A blank
 * one's empty name is saved as it is: the screens show "Untitled campaign".
 */
export const createCampaign: UseCase<
  { starter: CampaignStarter; offerId: string | null; plannedFor: LocalDate | null },
  { campaignId: string }
> = async (ctx, input) => {
  requireMarketing(ctx);
  await assertOfferFits(ctx, input.offerId);
  assertDayAhead(ctx, input.plannedFor);
  const { name, ...words } = STARTERS[input.starter];
  const campaignId = await campaignWrites.insertCampaign(ctx.tx, {
    name,
    createdBy: actorFields(ctx.actor).actorUserId,
    now: ctx.now,
    content: { ...words, offerId: input.offerId },
    plannedFor: input.plannedFor,
  });
  return { campaignId };
};

/** Plans a draft for a day on the calendar, or for none. It sends nothing. */
export const planCampaign: UseCase<{ campaignId: string; day: LocalDate | null }, void> = async (
  ctx,
  input
) => {
  requireMarketing(ctx);
  assertDayAhead(ctx, input.day);
  await campaignOr404(ctx, input.campaignId);
  if (!(await campaignWrites.planDraft(ctx.tx, input.campaignId, input.day, ctx.now))) {
    throw new ConflictError(NOT_A_DRAFT);
  }
};

/**
 * A copy of any campaign (a draft, a schedule, one already sent) as a new
 * draft by whoever copied it: the same subject, words, button, list, image
 * and offer, without its text (it costs money, and reaches phones), named "<name> (copy)", with no schedule, no planned day and no
 * broadcast.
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
      offerId: from.offerId,
      textBody: "",
    },
  });
  return { campaignId };
};

export const saveCampaignDraft: UseCase<
  { campaignId: string; fields: CampaignFields },
  void
> = async (ctx, input) => {
  requireMarketing(ctx);
  const { offerId } = await campaignOr404(ctx, input.campaignId);
  // One picked earlier may have ended since: it stays, and the send says so.
  if (input.fields.offerId !== offerId) await assertOfferFits(ctx, input.fields.offerId);
  if (!(await campaignWrites.updateDraft(ctx.tx, input.campaignId, input.fields, ctx.now))) {
    throw new ConflictError(NOT_A_DRAFT);
  }
};

/** Deletes a draft (never one sent or scheduled), logged on whoever deleted it. */
export const deleteCampaignDraft: UseCase<{ campaignId: string }, void> = async (ctx, input) => {
  requireMarketing(ctx);
  const campaign = await campaignOr404(ctx, input.campaignId);
  if (await hasTexts(ctx.tx, input.campaignId)) {
    throw new ConflictError("This campaign's SMS was already sent to some people, so it's kept.");
  }
  if (!(await campaignWrites.deleteDraft(ctx.tx, input.campaignId))) {
    throw new ConflictError("Only drafts can be deleted.");
  }
  await logCampaignEvent(ctx, {
    type: EVENT_TYPES.CAMPAIGN_DELETED,
    summary: deleteSummary(campaignLabel(campaign)),
    campaign,
  });
};
