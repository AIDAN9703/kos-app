import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { resolveDelivery } from "@/features/messaging/deliver";
import { messagingEnv } from "@/features/messaging/env";
import { requireActorCan, type StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { campaignProblem, pendingProblem, scheduleProblem } from "./domain/campaign-rules";
import { renderCampaignEmail } from "./lib/campaign-email";
import { marketingIsProduction } from "./marketing.config";
import type { Campaign } from "./marketing.types";
import { getCampaign } from "./queries/campaigns.reads";
import { audienceSize, pendingCount } from "./queries/contacts.reads";
import {
  BroadcastOutcomeUnknownError,
  cancelBroadcast,
  createBroadcast,
  sendTestEmail,
} from "./resend-marketing.service";
import {
  claimCampaignSend,
  recordCampaignBroadcast,
  releaseCampaignSend,
  unscheduleCampaign,
} from "./use-cases";

/**
 * Sending campaigns: the steps that call Resend between transactions. Each
 * checks marketing:send itself too, since it runs outside a use case.
 */

function contentOf(c: Campaign) {
  return {
    previewText: c.previewText,
    heading: c.heading,
    body: c.body,
    imageUrl: c.imageUrl,
    buttonLabel: c.buttonLabel,
    buttonUrl: c.buttonUrl,
  };
}

async function campaignOr404(id: string): Promise<Campaign> {
  const campaign = await getCampaign(db, id);
  if (!campaign) throw new AccessDenied("Campaign not found.", 404);
  return campaign;
}

/**
 * Send now, or schedule (rule 14.2: Resend adds the unsubscribe link and skips
 * anyone unsubscribed). Refused while an unsubscribe is still on its way to
 * Resend, so nobody who unsubscribed gets it. The draft is claimed first, so
 * two clicks never make two broadcasts; if Resend refuses, it's a draft again.
 * If Resend doesn't answer, the broadcast may be going out: the claim stays,
 * so the next click can't send it twice.
 */
export async function sendCampaignFlow(
  input: { campaignId: string; scheduledAt: Date | null },
  actor: StaffActor
): Promise<{ recipients: number; scheduled: boolean }> {
  requireActorCan(actor, { marketing: ["send"] });
  const now = new Date();
  const [campaign, policy, pending] = await Promise.all([
    campaignOr404(input.campaignId),
    getPolicy(db),
    pendingCount(db, !marketingIsProduction(), { unsubscribesOnly: true }),
  ]);
  if (campaign.status !== "DRAFT")
    throw new ConflictError("This campaign has already been sent or scheduled.");
  const problem =
    campaignProblem(campaign, policy.mailingAddress) ??
    pendingProblem(pending) ??
    (input.scheduledAt ? scheduleProblem(input.scheduledAt, now) : null);
  if (problem) throw new UserFacingError(problem);
  const recipients = await audienceSize(db, campaign.audience);
  if (recipients === 0) throw new UserFacingError("Nobody on that list is subscribed.");

  const email = renderCampaignEmail(contentOf(campaign), {
    kind: "broadcast",
    mailingAddress: policy.mailingAddress ?? "",
  });
  await runUseCase(
    claimCampaignSend,
    { campaignId: campaign.id, recipientCount: recipients, scheduledAt: input.scheduledAt },
    actor,
    { now }
  );
  let broadcastId: string;
  try {
    broadcastId = await createBroadcast({
      name: campaign.name,
      subject: campaign.subject,
      previewText: campaign.previewText,
      ...email,
      audience: campaign.audience,
      scheduledAt: input.scheduledAt,
    });
  } catch (error) {
    if (error instanceof BroadcastOutcomeUnknownError) {
      console.error(`[marketing] Campaign ${campaign.id}: no answer from Resend:`, error);
      throw new UserFacingError(
        "Resend didn't answer, so this campaign may already be going out. Check Broadcasts in Resend; if it isn't there, send it again as a new campaign."
      );
    }
    await runUseCase(releaseCampaignSend, { campaignId: campaign.id }, actor).catch(
      (release: unknown) =>
        console.error("[marketing] Couldn't put the campaign back to a draft:", release)
    );
    throw error;
  }
  await runUseCase(
    recordCampaignBroadcast,
    { campaignId: campaign.id, resendBroadcastId: broadcastId },
    actor
  );
  return { recipients, scheduled: input.scheduledAt !== null };
}

/**
 * A test copy to one inbox, with the sender's own first name filled in.
 * Nothing is recorded. Messaging's rule for team email applies (section 7):
 * outside production a test goes only to the team alert inbox or a
 * …@resend.dev address, so a preview never mails anyone else.
 */
export async function sendCampaignTestFlow(
  input: { campaignId: string; to: string; firstName: string },
  actor: StaffActor
): Promise<void> {
  requireActorCan(actor, { marketing: ["send"] });
  const [campaign, policy] = await Promise.all([campaignOr404(input.campaignId), getPolicy(db)]);
  if (!campaign.subject.trim()) throw new UserFacingError("Add a subject line first.");
  const delivery = resolveDelivery(input.to, "EMAIL", "team", messagingEnv());
  if (!delivery.deliverTo || delivery.redirected) {
    throw new UserFacingError(
      "Outside production, a test can go only to the team alert inbox or an @resend.dev address."
    );
  }
  const email = renderCampaignEmail(contentOf(campaign), {
    kind: "sample",
    mailingAddress: policy.mailingAddress ?? "",
    firstName: input.firstName,
  });
  await sendTestEmail(delivery.deliverTo, { subject: campaign.subject, ...email });
}

/** Cancels a schedule before it goes out: Resend first, then the campaign is a draft again. */
export async function cancelScheduledCampaignFlow(
  input: { campaignId: string },
  actor: StaffActor
): Promise<void> {
  requireActorCan(actor, { marketing: ["send"] });
  const campaign = await campaignOr404(input.campaignId);
  if (campaign.status !== "SCHEDULED" || !campaign.resendBroadcastId) {
    throw new ConflictError("Only a scheduled campaign can be cancelled.");
  }
  if (campaign.scheduledAt && campaign.scheduledAt.getTime() <= Date.now()) {
    throw new ConflictError("It's already gone out.");
  }
  await cancelBroadcast(campaign.resendBroadcastId);
  await runUseCase(
    unscheduleCampaign,
    { campaignId: campaign.id, resendBroadcastId: campaign.resendBroadcastId },
    actor
  );
}
