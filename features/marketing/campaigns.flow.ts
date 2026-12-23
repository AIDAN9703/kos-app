import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { resolveDelivery } from "@/features/messaging/deliver";
import { messagingEnv } from "@/features/messaging/env";
import type { JobResult } from "@/features/jobs/job.types";
import { requireActorCan, systemActor, type StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
  campaignProblem,
  emptyAudienceProblem,
  pendingProblem,
  scheduleProblem,
} from "./domain/campaign-rules";
import { offerForEmail } from "./domain/campaign-offer";
import { CHANGED_SINCE, isAsReviewed, type ReviewedCampaign } from "./domain/campaign-review";
import {
  campaignLabel,
  NO_ANSWER,
  NOT_A_DRAFT,
  scheduledOutcome,
  UNCONFIRMED_SCHEDULE,
} from "./domain/campaign-words";
import { renderCampaignEmail, type CampaignEmailContent } from "./lib/campaign-email";
import { marketingIsProduction } from "./marketing.config";
import type { Campaign } from "./marketing.types";
import { getCampaign, scheduledCampaignsDue } from "./queries/campaigns.reads";
import { audienceSize, pendingCount } from "./queries/contacts.reads";
import {
  BroadcastOutcomeUnknownError,
  cancelBroadcast,
  createBroadcast,
  getBroadcastState,
  ResendCallError,
  sendTestEmail,
} from "./resend-marketing.service";
import {
  claimCampaignSend,
  recordCampaignBroadcast,
  recordScheduledOutcome,
  releaseCampaignSend,
  unscheduleCampaign,
} from "./use-cases";

/**
 * Sending campaigns: the steps that call Resend between transactions. Each
 * checks marketing:send itself too, since it runs outside a use case.
 */

function contentOf(c: Campaign, now: Date): CampaignEmailContent {
  return {
    previewText: c.previewText,
    heading: c.heading,
    body: c.body,
    imageUrl: c.imageUrl,
    buttonLabel: c.buttonLabel,
    buttonUrl: c.buttonUrl,
    offer: c.offer && offerForEmail(c.offer, now),
  };
}

async function campaignOr404(id: string): Promise<Campaign> {
  const campaign = await getCampaign(db, id);
  if (!campaign) throw new AccessDenied("Campaign not found.", 404);
  return campaign;
}

/**
 * Send now, or schedule (rule 14.2: Resend adds the unsubscribe link and skips
 * anyone unsubscribed). Refused while anyone still has to come off Resend's
 * lists: an unsubscribe on its way there, or someone the rule leaves out now.
 * The draft is claimed first, so two clicks never make two broadcasts; if
 * Resend refuses, it's a draft again. If Resend doesn't answer, the broadcast
 * may be going out: the claim stays, so the next click can't send it twice.
 * The claim also holds the offer's row and asks whether its code works when
 * the email goes; what it returns is what goes out. Both the checks here and
 * the claim need the saved campaign to be the one the sender saw (`reviewed`),
 * so what was checked and counted is what goes.
 */
export async function sendCampaignFlow(
  input: { campaignId: string; scheduledAt: Date | null; reviewed: ReviewedCampaign },
  actor: StaffActor
): Promise<{ recipients: number; scheduled: boolean }> {
  requireActorCan(actor, { marketing: ["send"] });
  const now = new Date();
  const [campaign, policy, pending] = await Promise.all([
    campaignOr404(input.campaignId),
    getPolicy(db),
    pendingCount(db, !marketingIsProduction(), { removalsOnly: true }),
  ]);
  if (campaign.status !== "DRAFT") throw new ConflictError(NOT_A_DRAFT);
  if (!isAsReviewed(campaign, input.reviewed, now)) throw new ConflictError(CHANGED_SINCE);
  const problem =
    campaignProblem(campaign, policy.mailingAddress) ??
    pendingProblem(pending) ??
    (input.scheduledAt ? scheduleProblem(input.scheduledAt, now) : null);
  if (problem) throw new UserFacingError(problem);
  // Outside production only test addresses are in the "[test]" segments: count only those.
  const testAddressesOnly = !marketingIsProduction();
  const recipients = await audienceSize(db, campaign.audience, testAddressesOnly);
  if (recipients === 0) throw new UserFacingError(emptyAudienceProblem(testAddressesOnly));

  const claimed = await runUseCase(
    claimCampaignSend,
    {
      campaignId: campaign.id,
      reviewed: input.reviewed,
      recipientCount: recipients,
      scheduledAt: input.scheduledAt,
    },
    actor,
    { now }
  );
  let broadcastId: string;
  try {
    broadcastId = await createBroadcast({
      name: campaignLabel(claimed),
      subject: claimed.subject,
      previewText: claimed.previewText,
      ...renderCampaignEmail(contentOf(claimed, now), {
        kind: "broadcast",
        mailingAddress: policy.mailingAddress ?? "",
      }),
      audience: claimed.audience,
      scheduledAt: input.scheduledAt,
    });
  } catch (error) {
    if (error instanceof BroadcastOutcomeUnknownError) {
      console.error(`[marketing] Campaign ${campaign.id}: no answer from Resend:`, error);
      // Who pressed Send still goes in the history, noting Resend didn't answer.
      await runUseCase(
        recordCampaignBroadcast,
        { campaignId: campaign.id, resendBroadcastId: null },
        actor
      ).catch((log: unknown) => console.error("[marketing] Couldn't log the send:", log));
      throw new UserFacingError(NO_ANSWER);
    }
    console.error(`[marketing] Campaign ${campaign.id}: Resend refused it:`, error);
    await runUseCase(releaseCampaignSend, { campaignId: campaign.id }, actor);
    throw new UserFacingError(
      "Resend, the email service, rejected this campaign. Try again in a few minutes."
    );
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
 * off the live site a test goes only to the team alert inbox or a
 * …@resend.dev address, so neither a preview nor a build on a laptop mails
 * anyone else.
 */
export async function sendCampaignTestFlow(
  input: { campaignId: string; to: string; firstName: string },
  actor: StaffActor
): Promise<void> {
  requireActorCan(actor, { marketing: ["send"] });
  const [campaign, policy] = await Promise.all([campaignOr404(input.campaignId), getPolicy(db)]);
  if (!campaign.subject.trim()) throw new UserFacingError("Enter a subject line.");
  // Marketing's own "live site" (marketingIsProduction): messaging's takes a production build on
  // a laptop for it.
  const env = { ...messagingEnv(), production: marketingIsProduction() };
  const delivery = resolveDelivery(input.to, "EMAIL", "team", env);
  if (!delivery.deliverTo || delivery.redirected) {
    throw new UserFacingError(
      "Test emails from this test site can only be sent to the team alert inbox or an @resend.dev address."
    );
  }
  const email = renderCampaignEmail(contentOf(campaign, new Date()), {
    kind: "sample",
    mailingAddress: policy.mailingAddress ?? "",
    firstName: input.firstName,
  });
  await sendTestEmail(delivery.deliverTo, { subject: campaign.subject, ...email });
}

/**
 * Cancels a schedule before it goes out: Resend first (the broadcast is
 * deleted, which cancels its delivery), then the campaign is an editable
 * draft again, with no broadcast and no time: the next Send makes a new
 * broadcast. Resend decides whether it is too late; if it has sent or is
 * sending it, the campaign is left as it is (the hourly job marks it sent).
 * A schedule Resend never confirmed has no broadcast to cancel: refused, with
 * the words the campaign page shows for it. So is, off the live site, one the
 * live site scheduled: a copied database has its broadcast's id.
 */
export async function cancelScheduledCampaignFlow(
  input: { campaignId: string },
  actor: StaffActor
): Promise<void> {
  requireActorCan(actor, { marketing: ["send"] });
  const campaign = await campaignOr404(input.campaignId);
  if (campaign.status !== "SCHEDULED") {
    throw new ConflictError("Only a scheduled campaign can be cancelled.");
  }
  if (!campaign.resendBroadcastId) {
    // Resend didn't answer the Schedule: there's no broadcast here to cancel.
    throw new ConflictError(UNCONFIRMED_SCHEDULE);
  }
  const outcome = await cancelBroadcast(campaign.resendBroadcastId);
  if (outcome === "not_ours") {
    throw new ConflictError("This campaign was scheduled on the live site. Cancel it there.");
  }
  if (outcome === "sent") {
    throw new ConflictError("This campaign has already been sent and can't be cancelled.");
  }
  if (outcome === "queued") {
    throw new ConflictError("This campaign is already sending and can't be cancelled.");
  }
  await runUseCase(
    unscheduleCampaign,
    { campaignId: campaign.id, resendBroadcastId: campaign.resendBroadcastId },
    actor
  );
}

const FOLLOW_ACTOR = systemActor("campaign-status");

/** Scheduled campaigns one run asks Resend about. A run is hourly; more wait for the next. */
const FOLLOW_LIMIT = 50;

/**
 * The hourly job's check on scheduled campaigns whose time has passed: each
 * is asked of Resend (its broadcast), and the campaign follows what Resend
 * says (scheduledOutcome): sent becomes SENT with Resend's time, cancelled
 * there becomes a DRAFT again (one Resend calls "draft" only an hour after
 * its time, since a schedule not yet started may read so too), queued or
 * still scheduled stays as it is.
 * Nothing on screen guesses from the clock: a campaign shows what this
 * records. A refusal for one campaign is noted and the rest carry on; a rate
 * limit or an outage stops the check, and the next run carries on.
 */
export async function followScheduledCampaignsFlow(now: Date): Promise<JobResult> {
  const due = await scheduledCampaignsDue(db, now, FOLLOW_LIMIT);
  const counts = { checked: 0, sent: 0, backToDraft: 0, waiting: 0, failed: 0 };
  const notes: string[] = [];
  let stopped = false;

  for (const campaign of due) {
    let state: Awaited<ReturnType<typeof getBroadcastState>>;
    try {
      state = await getBroadcastState(campaign.resendBroadcastId);
    } catch (error) {
      counts.failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof ResendCallError && !error.retryable) {
        notes.push(`Campaign ${campaign.id}: ${message}`);
        continue;
      }
      notes.push(`Stopped checking campaigns: ${message}. The next run carries on.`);
      stopped = true;
      break;
    }
    counts.checked += 1;
    const outcome = scheduledOutcome(state?.status ?? null, campaign.scheduledAt, now);
    if (outcome === "WAIT") {
      counts.waiting += 1;
      continue;
    }
    const { changed } = await runUseCase(
      recordScheduledOutcome,
      {
        campaignId: campaign.id,
        resendBroadcastId: campaign.resendBroadcastId,
        outcome,
        sentAt: state?.sentAt ?? campaign.scheduledAt,
      },
      FOLLOW_ACTOR,
      { now }
    );
    if (!changed) continue;
    if (outcome === "SENT") counts.sent += 1;
    else counts.backToDraft += 1;
  }

  return {
    ok: counts.failed === 0 && !stopped,
    counts,
    ...(notes.length > 0 ? { notes } : {}),
  };
}
