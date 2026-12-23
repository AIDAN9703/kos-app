import { db } from "@/database/client";
import type { JobResult } from "@/features/jobs/job.types";
import { requireActorCan, systemActor, type Actor, type StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { broadcastsSentSince, getCampaign, type SentBroadcast } from "./queries/campaigns.reads";
import { getBroadcastResults, METRICS_MAX_IDS } from "./resend-marketing.service";
import { recordCampaignResults } from "./use-cases";

/**
 * What became of the campaigns that went out: Resend's counts, copied onto each campaign. A
 * campaign Resend says nothing of, or nothing yet, keeps what it has.
 */

/** From then on a campaign's counts hardly move, and Resend may have dropped its emails. */
const FOLLOWED_DAYS = 30;
const daysBefore = (now: Date) => new Date(now.getTime() - FOLLOWED_DAYS * 24 * 60 * 60 * 1000);

/** Resend's answers can be this old, so asking again sooner says nothing new. */
const FRESH_MS = 15 * 60 * 1000;

/** Asks Resend about these (up to METRICS_MAX_IDS) and records it. Returns how many it had news of. */
async function refresh(broadcasts: SentBroadcast[], actor: Actor, now: Date): Promise<number> {
  const since = new Date(Math.min(...broadcasts.map((b) => b.since.getTime())));
  const results = await getBroadcastResults(
    broadcasts.map((b) => b.resendBroadcastId),
    since
  );
  let updated = 0;
  for (const { id, resendBroadcastId } of broadcasts) {
    const counts = results.get(resendBroadcastId);
    // In the first minutes it says 0 of everything: nothing is in yet, and 0 would read as a failure.
    if (!counts || counts.delivered + counts.bounced === 0) continue;
    const { changed } = await runUseCase(
      recordCampaignResults,
      { campaignId: id, resendBroadcastId, counts },
      actor,
      { now }
    );
    if (changed) updated += 1;
  }
  return updated;
}

/** The hourly job: every campaign that went out in the last 30 days. */
export async function refreshRecentResultsFlow(now: Date): Promise<JobResult> {
  const broadcasts = await broadcastsSentSince(db, daysBefore(now));
  const counts = { campaigns: broadcasts.length, updated: 0, failed: 0 };
  const notes: string[] = [];
  for (let i = 0; i < broadcasts.length; i += METRICS_MAX_IDS) {
    const some = broadcasts.slice(i, i + METRICS_MAX_IDS);
    try {
      counts.updated += await refresh(some, systemActor("campaign-results"), now);
    } catch (error) {
      counts.failed += some.length;
      notes.push(error instanceof Error ? error.message : String(error));
    }
  }
  return { ok: counts.failed === 0, counts, ...(notes.length > 0 ? { notes } : {}) };
}

/**
 * Opening a campaign that went out: asks Resend again when what's here is over 15 minutes old.
 * One older than 30 days keeps the counts it has.
 */
export async function refreshCampaignResultsFlow(
  { campaignId, now }: { campaignId: string; now: Date },
  actor: StaffActor
): Promise<{ changed: boolean }> {
  requireActorCan(actor, { marketing: ["send"] });
  const campaign = await getCampaign(db, campaignId, now);
  if (!campaign) throw new AccessDenied("Campaign not found.", 404);
  const { resendBroadcastId, results, sentAt, scheduledAt } = campaign;
  if (campaign.status !== "SENT" || !resendBroadcastId || !sentAt) return { changed: false };
  const settled =
    sentAt < daysBefore(now) || now.getTime() - (results?.at.getTime() ?? 0) < FRESH_MS;
  if (results && settled) return { changed: false };
  const updated = await refresh(
    [{ id: campaign.id, resendBroadcastId, since: scheduledAt ?? sentAt }],
    actor,
    now
  );
  return { changed: updated > 0 };
}
