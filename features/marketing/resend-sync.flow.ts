import { db } from "@/database/client";
import { findCustomerByEmail } from "@/features/customers/queries/customers.reads";
import { forgetInResendFlow } from "@/features/customers/use-cases/forget-in-resend.flow";
import type { JobResult } from "@/features/jobs/job.types";
import { claimJobRun, finishJobRun } from "@/features/jobs/queries/job-runs.writes";
import { requireActorCan, systemActor, type StaffActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { followScheduledCampaignsFlow } from "./campaigns.flow";
import { maskEmail } from "./domain/lists";
import { unsubscribedInScope, type UnsubscribeCheckResult } from "./domain/resend-check";
import { marketingIsProduction, TEST_ADDRESS_DOMAIN } from "./marketing.config";
import {
  pendingForResend,
  syncedSubscribersByEmail,
  type PendingContact,
} from "./queries/contacts.reads";
import {
  listEveryoneContacts,
  pushContact,
  ResendCallError,
  takeOffLists,
  unsubscribeContact,
} from "./resend-marketing.service";
import { recordOffLists, recordResendSync } from "./use-cases";

const ACTOR = systemActor("resend-sync");

/** The marketing-sync job's share of a run: the cron route allows 300 seconds. */
const DEFAULT_LIMIT = 1000;
const TIME_BUDGET_MS = 240_000;

/**
 * What a contact sync claims in job_run, so the hourly job and "Sync contacts" never push the same
 * people at once: one would find a contact the other had just replaced, and read that as the
 * person's own unsubscribe. Its row says only that a sync ran: what went wrong is in the job's own.
 */
const SYNC_CLAIM = "resend-contacts";
/** A sync stops itself well before this, and its function is cut off: one still open died. */
const STALE_SYNC_MS = 6 * 60_000;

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
export const SYNC_FAILED = "Something went wrong. Try again in a minute.";

/** What staff read when the hourly sync, or someone else's, is going. */
export const SYNC_RUNNING = "A sync is already running. Try again in a few minutes.";

/**
 * The hourly marketing-sync job. First, scheduled campaigns whose time has
 * passed follow what Resend says (followCampaigns; its counts are prefixed
 * "campaigns"). Then it brings Resend up to date with customers
 * (resendAction), up to `limit` of them, one transaction each, the ones
 * coming off first, then the oldest change:
 * - everyone who gets marketing email (domain/mailable.ts), a new guest
 *   included, goes on Resend's lists;
 * - everyone who unsubscribed is unsubscribed there, on a contact Resend
 *   already has, even once their address was cleared here;
 * - someone Resend has whom the rule now leaves out (a new captain, a
 *   broker's client) comes off its lists, and is never marked unsubscribed.
 * Off the live site only …@resend.dev addresses go.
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

/** What a push came to: Resend's contact for them, and its word on an unsubscribe KOS didn't see. */
type Pushed = { resendContactId: string | null; unsubscribedInResend: boolean };

/** Resend kept a deleted guest's contact: someone has to remove it there by hand. The sync carries on. */
class LeftInResendError extends Error {}

/** Tells Resend about one waiting customer, and records it. What came of it, as the job counts it. */
async function syncOne(
  row: PendingContact
): Promise<"pushed" | "takenOff" | "unsubscribedInResend" | "changedMeanwhile" | "deleted"> {
  const { id: customerId, email, resendContactId } = row;
  if (row.action === "TAKE_OUT") {
    await takeOffLists({ resendContactId, email });
    await runUseCase(recordOffLists, { customerId, resendContactId }, ACTOR);
    return "takenOff";
  }
  const reconsented = row.action === "SUBSCRIBE" && row.reconsented;
  const outcome: Pushed =
    // Someone who gets marketing email has an address.
    row.action === "SUBSCRIBE" && email !== null
      ? await pushContact({
          email,
          name: row.name,
          source: row.source,
          resendContactId,
          reconsented,
        })
      : {
          resendContactId: await unsubscribeContact({ resendContactId, email }),
          unsubscribedInResend: false,
        };
  const { synced, gone } = await runUseCase(
    recordResendSync,
    { customerId, readUpdatedAt: row.updatedAt, ...outcome, reconsented },
    ACTOR
  );
  if (gone) {
    // Deleted while this was on its way: nobody in KOS could unsubscribe the contact it left.
    // Unless someone has the address now (joinListRecord): then the contact is theirs.
    const theirs = email !== null && (await findCustomerByEmail(db, email)) !== null;
    if (outcome.resendContactId && !theirs) {
      await forgetInResendFlow({ resendContactId: outcome.resendContactId, email }).catch(
        (error: unknown) => {
          throw new LeftInResendError(messageOf(error));
        }
      );
    }
    return "deleted";
  }
  if (!synced) return "changedMeanwhile";
  return outcome.unsubscribedInResend ? "unsubscribedInResend" : "pushed";
}

/** A customer in the job's notes and the server log: their address, masked, or Resend's id without one. */
const nameInLog = (row: PendingContact) =>
  row.email ? maskEmail(row.email) : `contact ${row.resendContactId}`;

interface SyncSlice {
  result: JobResult;
  failedIds: string[];
  page: { refused: string | null; stopped: string | null };
}

/**
 * One slice of the sync ("Sync to Resend" calls it until nothing is left),
 * one at a time (SYNC_CLAIM): while another is going it does nothing, and
 * `page.stopped` says so.
 * `skipIds` are the contacts Resend refused earlier in the same round, so
 * they don't fill every slice; `failedIds` are this slice's refusals.
 * `result.notes` keep Resend's own messages for the job's record; `page` says
 * the same in plain words for the Sync button: the first refused address,
 * masked, and why the slice stopped.
 */
export async function syncResendSliceFlow(o: {
  limit: number;
  skipIds?: readonly string[];
}): Promise<SyncSlice> {
  const now = new Date();
  const claim = await inTransaction((tx) =>
    claimJobRun(tx, {
      job: SYNC_CLAIM,
      now,
      staleBefore: new Date(now.getTime() - STALE_SYNC_MS),
    })
  );
  if (!claim.claimed) {
    return {
      result: { ok: true, counts: {}, notes: ["Another sync was running."] },
      failedIds: [],
      page: { refused: null, stopped: SYNC_RUNNING },
    };
  }
  try {
    return await syncSlice(o);
  } finally {
    const done = { ok: true, result: null, error: null, finishedAt: new Date() };
    await inTransaction((tx) => finishJobRun(tx, claim.id, done)).catch((error: unknown) =>
      console.error("[marketing] Couldn't close the sync's claim:", error)
    );
  }
}

async function syncSlice(o: { limit: number; skipIds?: readonly string[] }): Promise<SyncSlice> {
  const stopAt = Date.now() + TIME_BUDGET_MS;
  const rows = await pendingForResend(db, {
    limit: o.limit,
    testAddressesOnly: !marketingIsProduction(),
    skipIds: o.skipIds,
  });
  const counts = {
    waiting: rows.length,
    pushed: 0,
    takenOff: 0,
    unsubscribedInResend: 0,
    changedMeanwhile: 0,
    deleted: 0,
    failed: 0,
    left: 0,
  };
  const notes: string[] = [];
  const failedIds: string[] = [];
  const page: SyncSlice["page"] = { refused: null, stopped: null };

  for (const [i, row] of rows.entries()) {
    if (Date.now() >= stopAt) {
      counts.left = rows.length - i;
      notes.push("Stopped for time; the next sync carries on.");
      break;
    }
    try {
      counts[await syncOne(row)] += 1;
    } catch (error) {
      if (error instanceof LeftInResendError) {
        console.error("[marketing] Sync to Resend:", error.message);
        counts.failed += 1;
        notes.push(error.message);
        continue;
      }
      if (error instanceof ResendCallError && !error.retryable) {
        counts.failed += 1;
        failedIds.push(row.id);
        notes.push(`${nameInLog(row)}: ${error.message}`);
        page.refused ??= row.email && maskEmail(row.email);
        continue;
      }
      counts.failed += 1;
      counts.left = rows.length - i - 1;
      notes.push(`Stopped at ${nameInLog(row)}: ${messageOf(error)}`);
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

/** How long one "Sync unsubscribes" call reads before handing back where it got to. */
const CHECK_TIME_BUDGET_MS = 20_000;

/**
 * "Sync unsubscribes", once, for unsubscribes KOS missed (a webhook that
 * never arrived): reads the contacts in Resend's Everyone segment a page at
 * a time, from `after`, and records each one Resend shows unsubscribed whom
 * KOS doesn't have as unsubscribed, through the sync's own path (recordResendSync:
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
    console.error("[marketing] Sync unsubscribes stopped:", error.message);
    result.error = error.retryable
      ? EMAIL_SERVICE_BUSY
      : "The email service rejected the request. Try again later.";
  }
  return result;
}
