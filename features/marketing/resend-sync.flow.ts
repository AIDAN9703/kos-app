import { db } from "@/database/client";
import type { JobResult } from "@/features/jobs/job.types";
import { requireActorCan, systemActor, type StaffActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { followScheduledCampaignsFlow } from "./campaigns.flow";
import { marketingStatus, maskEmail } from "./domain/lists";
import { unsubscribedInScope, type UnsubscribeCheckResult } from "./domain/resend-check";
import { marketingIsProduction, TEST_ADDRESS_DOMAIN } from "./marketing.config";
import { pendingForResend, syncedSubscribersByEmail } from "./queries/contacts.reads";
import { listEveryoneContacts, pushContact, ResendCallError } from "./resend-marketing.service";
import { recordResendSync } from "./use-cases";

const ACTOR = systemActor("resend-sync");

/** The marketing-sync job's share of a run: the cron route allows 300 seconds. */
const DEFAULT_LIMIT = 1000;
const TIME_BUDGET_MS = 240_000;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * What staff read when the email service stops a sync or a check: a rate
 * limit or an outage. Resend's own message goes to the server log (and the
 * job's notes), never to the page.
 */
export const EMAIL_SERVICE_BUSY = "The email service is busy. Wait a minute before you retry.";

/** What staff read when a sync stopped on our side (the database, say); the cause is in the server log. */
export const SYNC_FAILED = "Something went wrong on our side. Try again in a minute.";

/**
 * The hourly marketing-sync job. First, scheduled campaigns whose time has
 * passed follow what Resend says (followCampaigns; its counts are prefixed
 * "campaigns"). Then it pushes customer consent changes to Resend
 * (`resend_synced_at IS NULL`), up to `limit` of them, unsubscribes first,
 * then the oldest change, one transaction each. Nothing is added automatically: only customers on the
 * marketing list (consent given, or an unsubscribe) are pushed, and an
 * unsubscribed one only to a contact Resend already has. Outside production
 * only …@resend.dev addresses go.
 *
 * Resend has the last word on unsubscribes KOS didn't see: a subscribed
 * customer Resend shows unsubscribed is unsubscribed here too
 * (recordResendSync), unless they agreed again after an unsubscribe KOS
 * recorded (the read's `reconsented`).
 *
 * A contact Resend refuses (a 4xx) is counted, noted and left waiting; the
 * rest carry on. A rate limit or an outage stops the run: the next one picks
 * up where it left off. Safe to repeat. This is the marketing-sync job's step.
 */
export async function syncCustomersToResendFlow(now: Date = new Date()): Promise<JobResult> {
  const campaigns = await followCampaigns(now);
  const contacts = (await syncResendSliceFlow({ limit: DEFAULT_LIMIT })).result;
  const notes = [...(contacts.notes ?? []), ...(campaigns.notes ?? [])];
  return {
    ok: contacts.ok && campaigns.ok,
    counts: {
      ...contacts.counts,
      ...Object.fromEntries(
        Object.entries(campaigns.counts).map(([k, v]) => [
          `campaigns${k[0].toUpperCase()}${k.slice(1)}`,
          v,
        ])
      ),
    },
    ...(notes.length > 0 ? { notes } : {}),
  };
}

/**
 * The job's other half: scheduled campaigns whose time has passed follow
 * what Resend says (followScheduledCampaignsFlow). Only this job does it. A
 * failure here never stops the contact sync.
 */
async function followCampaigns(now: Date): Promise<JobResult> {
  try {
    return await followScheduledCampaignsFlow(now);
  } catch (error) {
    console.error("[marketing] Checking scheduled campaigns failed:", error);
    return {
      ok: false,
      counts: { failed: 1 },
      notes: [`Checking scheduled campaigns failed: ${messageOf(error)}`],
    };
  }
}

/**
 * One slice of the sync ("Sync to Resend" calls it until nothing is left).
 * `skipIds` are the contacts Resend refused earlier in the same round, so
 * they don't fill every slice; `failedIds` are this slice's refusals.
 * `result.notes` keep Resend's own messages for the job's record; `page` says
 * the same in plain words for the Sync button: the first refused address,
 * masked, and why the slice stopped.
 */
export async function syncResendSliceFlow(o: {
  limit: number;
  skipIds?: readonly string[];
}): Promise<{
  result: JobResult;
  failedIds: string[];
  page: { refused: string | null; stopped: string | null };
}> {
  const stopAt = Date.now() + TIME_BUDGET_MS;
  const rows = await pendingForResend(db, {
    limit: o.limit,
    testAddressesOnly: !marketingIsProduction(),
    skipIds: o.skipIds,
  });
  const counts = {
    waiting: rows.length,
    pushed: 0,
    unsubscribedInResend: 0,
    changedMeanwhile: 0,
    failed: 0,
    left: 0,
  };
  const notes: string[] = [];
  const failedIds: string[] = [];
  const page: { refused: string | null; stopped: string | null } = {
    refused: null,
    stopped: null,
  };

  for (const [i, row] of rows.entries()) {
    if (Date.now() >= stopAt) {
      counts.left = rows.length - i;
      notes.push("Stopped for time; the next sync carries on.");
      break;
    }
    const subscribed = marketingStatus(row) === "SUBSCRIBED";
    try {
      const outcome = await pushContact({
        email: row.email,
        name: row.name,
        source: row.source,
        subscribed,
        resendContactId: row.resendContactId,
        reconsented: subscribed && row.reconsented,
      });
      const { synced } = await runUseCase(
        recordResendSync,
        {
          customerId: row.id,
          readUpdatedAt: row.updatedAt,
          resendContactId: outcome.resendContactId,
          unsubscribedInResend: outcome.unsubscribedInResend,
        },
        ACTOR
      );
      if (!synced) counts.changedMeanwhile += 1;
      else if (outcome.unsubscribedInResend) counts.unsubscribedInResend += 1;
      else counts.pushed += 1;
    } catch (error) {
      if (error instanceof ResendCallError && !error.retryable) {
        counts.failed += 1;
        failedIds.push(row.id);
        notes.push(`${maskEmail(row.email)}: ${error.message}`);
        page.refused ??= maskEmail(row.email);
        continue;
      }
      counts.failed += 1;
      counts.left = rows.length - i - 1;
      notes.push(`Stopped at ${maskEmail(row.email)}: ${messageOf(error)}`);
      page.stopped = error instanceof ResendCallError ? EMAIL_SERVICE_BUSY : SYNC_FAILED;
      break;
    }
  }

  return {
    result: {
      ok: counts.failed === 0 && !page.stopped,
      counts,
      ...(notes.length > 0 ? { notes } : {}),
    },
    failedIds,
    page,
  };
}

/** How long one "Check with Resend" call reads before handing back where it got to. */
const CHECK_TIME_BUDGET_MS = 20_000;

/**
 * "Check with Resend", once, for unsubscribes KOS missed (a webhook that
 * never arrived): reads the contacts in Resend's Everyone segment a page at
 * a time, from `after`, and records each one Resend shows unsubscribed whom
 * KOS still has subscribed, through the sync's own path (recordResendSync:
 * the unsubscribe is recorded, as Resend's, and the customer counts as
 * synced, so no campaign waits for it). A customer with a change still
 * waiting for Resend is left to the sync, which reads Resend first.
 * Outside production only the "[test]" segment and …@resend.dev addresses,
 * as in the sync. Paced like the sync (pace()); it reads for about 20
 * seconds, then returns `next` so the page calls again; a rate limit, an
 * outage or a refusal returns where it stopped, with a plain line for the
 * page (Resend's own message goes to the server log). Safe to repeat:
 * someone recorded once is no longer subscribed here. marketing:send.
 */
export async function checkUnsubscribesWithResendFlow(
  input: { after: string | null },
  actor: StaffActor
): Promise<UnsubscribeCheckResult> {
  requireActorCan(actor, { marketing: ["send"] });
  const production = marketingIsProduction();
  const stopAt = Date.now() + CHECK_TIME_BUDGET_MS;
  const result: UnsubscribeCheckResult = {
    checked: 0,
    newlyUnsubscribed: 0,
    next: input.after,
    error: null,
  };
  let after = input.after;
  try {
    do {
      const page = await listEveryoneContacts(after);
      const { inScope, unsubscribed } = unsubscribedInScope(
        page.contacts,
        production ? null : TEST_ADDRESS_DOMAIN
      );
      if (unsubscribed.length > 0) {
        const contactOf = new Map(unsubscribed.map((c) => [c.email, c]));
        const subscribers = await syncedSubscribersByEmail(db, [...contactOf.keys()], !production);
        for (const customer of subscribers) {
          const { synced } = await runUseCase(
            recordResendSync,
            {
              customerId: customer.id,
              readUpdatedAt: customer.updatedAt,
              resendContactId:
                customer.resendContactId ?? contactOf.get(customer.email)?.id ?? null,
              unsubscribedInResend: true,
            },
            actor
          );
          if (synced) result.newlyUnsubscribed += 1;
        }
      }
      result.checked += inScope;
      after = page.next;
      result.next = after;
    } while (after && Date.now() < stopAt);
  } catch (error) {
    if (!(error instanceof ResendCallError)) throw error;
    // `next` is still the page that failed: the next call reads it again. Staff read plain
    // words beside Retry; Resend's own message is for the server log.
    console.error("[marketing] Check unsubscribes stopped:", error.message);
    result.error = error.retryable ? EMAIL_SERVICE_BUSY : "The email service refused the check.";
  }
  return result;
}
